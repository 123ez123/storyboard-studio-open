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
import { entitiesRoutes } from './routes/entities.js'
import { collabRoutes } from './routes/collab.js'
import { authRoutes } from './routes/auth.js'
import { systemLogsRoutes } from './routes/systemLogs.js'
import { systemSettingsRoutes } from './routes/systemSettings.js'
import { backupsRoutes } from './routes/backups.js'
import { assetCatalogRoutes, managedAssetPublicRoot } from './routes/assetCatalog.js'
import { editingExportRoutes } from './routes/editingExport.js'
import { blenderRoutes } from './routes/blender.js'
import { artDesignRoutes } from './routes/artDesign.js'
import { nineGridRoutes } from './routes/nineGrid.js'
import { seedanceRoutes } from './routes/seedance.js'
import fs from 'fs'
import { bootstrapTaskQueue } from './queue/queue.js'
import { configureTaskWorker, registerTaskHandler, startTaskWorker, stopTaskWorker } from './queue/worker.js'
import { handleImageGenerateTask, handleImageInpaintTask } from './queue/handlers/imageTasks.js'
import { handleVideoGenerateTask } from './queue/handlers/videoTask.js'
import { handleArtImageGenerateTask } from './queue/handlers/artImageTask.js'
import { handleNineGridGenerateTask } from './queue/handlers/nineGridTask.js'
import { handleSeedanceExtractTask, handleSeedancePreviewTask, handleSeedanceVideoTask } from './queue/handlers/seedanceTasks.js'
import { migrateToGlobalPool } from './services/migrationService.js'
import { broadcastLog, addLogClient } from './services/logStream.js'
import { initializeAuthDb } from './services/authDb.js'
import type { LogEntry } from './services/logStream.js'
import { recordSystemLog } from './services/systemLog.js'
import { runStartupHealthCheck } from './services/startupHealth.js'
import { readSystemSettings } from './services/systemSettings.js'

// 捕获应用级 console 日志并广播到 SSE
const _log = console.log.bind(console)
const _warn = console.warn.bind(console)
const _error = console.error.bind(console)
const nowStr = () => new Date().toLocaleTimeString('zh-CN', { hour12: false })
const stringifyLogArg = (value: unknown) => {
  if (typeof value === 'string') return value
  if (value instanceof Error) {
    return JSON.stringify({ name: value.name, message: value.message, stack: value.stack })
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}
console.log = (...args: unknown[]) => {
  _log(...args)
  broadcastLog({ time: nowStr(), level: 'info', message: args.map(stringifyLogArg).join(' ') })
}
console.warn = (...args: unknown[]) => {
  _warn(...args)
  broadcastLog({ time: nowStr(), level: 'warn', message: args.map(stringifyLogArg).join(' ') })
}
console.error = (...args: unknown[]) => {
  _error(...args)
  broadcastLog({ time: nowStr(), level: 'error', message: args.map(stringifyLogArg).join(' ') })
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const isDev = process.env.NODE_ENV !== 'production'
const fastify = Fastify({
  logger: isDev
    ? { level: 'info', transport: { target: 'pino-pretty', options: { colorize: true } } }
    : true,
})

function shouldBroadcastRequestLog(url: string) {
  // 静态媒体请求数量很大，前端日志面板只保留业务接口，避免图片/视频加载刷屏拖慢页面。
  return !(
    url.startsWith('/images/')
    || url.startsWith('/managed-assets/')
  )
}

// 拦截 Fastify 请求/响应日志，推送到 SSE 日志流
fastify.addHook('onRequest', (request, _reply, done) => {
  if (shouldBroadcastRequestLog(request.url)) {
    broadcastLog({
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      level: 'info',
      message: `${request.method} ${request.url}`,
    })
  }
  done()
})

fastify.addHook('onResponse', (request, reply, done) => {
  const elapsed = Math.round(reply.elapsedTime)
  if (reply.statusCode >= 400 || shouldBroadcastRequestLog(request.url)) {
    broadcastLog({
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      level: reply.statusCode >= 400 ? 'error' : 'info',
      message: `${reply.statusCode} ${request.method} ${request.url}`,
      detail: `${elapsed}ms`,
    })
  }
  done()
})

fastify.addHook('onError', (_request, _reply, error, done) => {
  broadcastLog({
    time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    level: 'error',
    message: error.message,
  })
  recordSystemLog({
    request: _request,
    level: 'error',
    category: 'system',
    action: 'api_error',
    result: 'failed',
    message: '接口执行异常',
    raw_error: error,
  })
  done()
})

registerTaskHandler('image.generate', handleImageGenerateTask)
registerTaskHandler('image.inpaint', handleImageInpaintTask)
registerTaskHandler('video.generate', handleVideoGenerateTask)
registerTaskHandler('art.image.generate', handleArtImageGenerateTask)
registerTaskHandler('nine-grid.generate', handleNineGridGenerateTask)
registerTaskHandler('seedance.extract', handleSeedanceExtractTask)
registerTaskHandler('seedance.preview.generate', handleSeedancePreviewTask)
registerTaskHandler('seedance.video.generate', handleSeedanceVideoTask)
const taskBootstrap = await bootstrapTaskQueue()
const systemSettings = readSystemSettings()
configureTaskWorker({
  concurrency: systemSettings.runtime.task_queue_concurrency,
  paused: systemSettings.runtime.task_queue_paused,
})
startTaskWorker()
initializeAuthDb()
await runStartupHealthCheck(taskBootstrap.recoveredInterruptedTasks)

// 迁移资产到全局池（首次启动时执行）
await migrateToGlobalPool()

await fastify.register(cors, { origin: true })
await fastify.register(multipart, { limits: { fileSize: 50 * 1024 * 1024 } })

// 静态服务：项目图片
const projectsDir = config.projectsDir.replace(/\//g, path.sep)
fs.mkdirSync(projectsDir, { recursive: true })
await fastify.register(staticPlugin, {
  root: projectsDir,
  prefix: '/images/',
})

// 静态服务：全局参考图
const globalRefsDir = path.join(config.assetsDir.replace(/\//g, path.sep), '_global', 'references')
fs.mkdirSync(globalRefsDir, { recursive: true })
await fastify.register(staticPlugin, {
  root: globalRefsDir,
  prefix: '/images/refs/',
  decorateReply: false,
})

// 静态服务：美术资产管理上传的文件
const managedAssetsDir = managedAssetPublicRoot()
fs.mkdirSync(managedAssetsDir, { recursive: true })
await fastify.register(staticPlugin, {
  root: managedAssetsDir,
  prefix: '/managed-assets/',
  decorateReply: false,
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
    await app.register(entitiesRoutes)
    await app.register(collabRoutes)
    await app.register(authRoutes)
    await app.register(systemLogsRoutes)
    await app.register(systemSettingsRoutes)
    await app.register(backupsRoutes)
    await app.register(assetCatalogRoutes)
    await app.register(editingExportRoutes)
    await app.register(blenderRoutes)
    await app.register(artDesignRoutes)
    await app.register(nineGridRoutes)
    await app.register(seedanceRoutes)

    // SSE 日志流
    app.get('/logs/stream', (request, reply) => {
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      })
      reply.raw.write('event: connected\n\n')

      const unsubscribe = addLogClient((line: string) => {
        try {
          reply.raw.write(`data: ${JSON.stringify(line)}\n\n`)
        } catch {}
      })

      request.raw.on('close', unsubscribe)

      // 心跳
      const heartbeat = setInterval(() => {
        try { reply.raw.write(':ping\n\n') } catch { clearInterval(heartbeat) }
      }, 15000)

      request.raw.on('close', () => clearInterval(heartbeat))
    })
  },
  { prefix: '/api' }
)

fastify.addHook('onClose', async () => {
  await stopTaskWorker()
})

try {
  await fastify.listen({ port: config.port, host: config.host })
  console.log(`\n✅ 分镜平台后端已启动`)
  console.log(`   本机访问：http://localhost:${config.port}`)
  console.log(`   局域网访问：http://<本机IP>:${config.port}`)
  console.log(`   项目数据目录：${projectsDir}\n`)
} catch (err) {
  fastify.log.error(err)
  process.exit(1)
}
