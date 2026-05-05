import 'dotenv/config'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import staticPlugin from '@fastify/static'
import multipart from '@fastify/multipart'
import path from 'path'
import { fileURLToPath } from 'url'
import { config } from './config.js'
import { projectsRoutes } from './routes/projects.js'
import { shotsRoutes } from './routes/shots.js'
import { imagesRoutes } from './routes/images.js'
import { aiRoutes } from './routes/ai.js'
import { referencesRoutes } from './routes/references.js'
import { eventsRoutes } from './routes/events.js'
import { videosRoutes } from './routes/videos.js'
import { tasksRoutes } from './routes/tasks.js'
import { assetsRoutes } from './routes/assets.js'
import fs from 'fs'
import { bootstrapTaskQueue } from './queue/queue.js'
import { registerTaskHandler, startTaskWorker, stopTaskWorker } from './queue/worker.js'
import { handleImageGenerateTask, handleImageInpaintTask } from './queue/handlers/imageTasks.js'
import { handleVideoGenerateTask } from './queue/handlers/videoTask.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const isDev = process.env.NODE_ENV !== 'production'
const fastify = Fastify({
  logger: isDev
    ? { level: 'info', transport: { target: 'pino-pretty', options: { colorize: true } } }
    : true,
})

registerTaskHandler('image.generate', handleImageGenerateTask)
registerTaskHandler('image.inpaint', handleImageInpaintTask)
registerTaskHandler('video.generate', handleVideoGenerateTask)
await bootstrapTaskQueue()
startTaskWorker()

await fastify.register(cors, { origin: true })
await fastify.register(multipart, { limits: { fileSize: 50 * 1024 * 1024 } })

// 静态服务：项目图片
const projectsDir = config.projectsDir.replace(/\//g, path.sep)
fs.mkdirSync(projectsDir, { recursive: true })
await fastify.register(staticPlugin, {
  root: projectsDir,
  prefix: '/images/',
})

// 静态服务：前端构建产物（生产模式）
const frontendDist = path.join(__dirname, '../../frontend/dist')
if (fs.existsSync(frontendDist)) {
  await fastify.register(staticPlugin, {
    root: frontendDist,
    prefix: '/',
    decorateReply: false,
  })
  // SPA 回退
  fastify.setNotFoundHandler((_req, reply) => {
    reply.sendFile('index.html', frontendDist)
  })
}

// API 路由
await fastify.register(
  async (app) => {
    await app.register(projectsRoutes)
    await app.register(shotsRoutes)
    await app.register(imagesRoutes)
    await app.register(aiRoutes)
    await app.register(referencesRoutes)
    await app.register(eventsRoutes)
    await app.register(videosRoutes)
    await app.register(tasksRoutes)
    await app.register(assetsRoutes)
  },
  { prefix: '/api' }
)

fastify.addHook('onClose', async () => {
  await stopTaskWorker()
})

try {
  await fastify.listen({ port: config.port, host: '127.0.0.1' })
  console.log(`\n✅ 分镜平台后端已启动`)
  console.log(`   本机访问：http://localhost:${config.port}`)
  console.log(`   局域网访问：http://<本机IP>:${config.port}`)
  console.log(`   项目数据目录：${projectsDir}\n`)
} catch (err) {
  fastify.log.error(err)
  process.exit(1)
}
