import fs from 'fs'
import { config } from '../config.js'
import { listTasks } from '../queue/queue.js'
import { recordSystemLog } from './systemLog.js'
import { getAuthDbPath } from './authDb.js'

function existsDir(pathname: string) {
  try {
    return fs.existsSync(pathname) && fs.statSync(pathname).isDirectory()
  } catch {
    return false
  }
}

function maskConfigured(value: string) {
  return value.trim().length > 0
}

export async function runStartupHealthCheck(recoveredInterruptedTasks: number) {
  const projectsDirOk = existsDir(config.projectsDir)
  const assetsDirOk = existsDir(config.assetsDir)
  const authDbOk = fs.existsSync(getAuthDbPath())
  const tasks = await listTasks()
  const runningTasks = tasks.filter((task) => task.status === 'running').length
  const pendingTasks = tasks.filter((task) => task.status === 'pending').length
  const failedTasks = tasks.filter((task) => task.status === 'failed').length
  const missingKeys = [
    !maskConfigured(config.llm.apiKey) ? 'LLM_API_KEY' : '',
    config.image.model === 'plato_ai' && !maskConfigured(config.platoAI.apiKey) ? 'PLATO_AI_API_KEY' : '',
    config.image.model === 'runninghub' && !maskConfigured(config.runningHub.apiKey) ? 'RUNNINGHUB_API_KEY' : '',
    config.video.enabled && !config.video.placeholder && !maskConfigured(config.runningHub.apiKey) ? 'RUNNINGHUB_API_KEY' : '',
    config.arkSeedance.provider === 'ark' && !maskConfigured(config.arkSeedance.apiKey) ? 'ARK_API_KEY' : '',
  ].filter(Boolean)

  const ok = projectsDirOk && assetsDirOk && authDbOk && missingKeys.length === 0
  const warnings: string[] = []
  if (!projectsDirOk) warnings.push('projects 数据目录不存在或不可读')
  if (!assetsDirOk) warnings.push('assets 素材目录不存在或不可读')
  if (!authDbOk) warnings.push('登录数据库文件暂未生成')
  if (missingKeys.length > 0) warnings.push(`缺少配置：${missingKeys.join(', ')}`)
  if (recoveredInterruptedTasks > 0) warnings.push(`已恢复 ${recoveredInterruptedTasks} 个上次中断的运行中任务`)

  recordSystemLog({
    level: ok ? 'info' : 'warn',
    category: 'system',
    action: 'startup_health_check',
    result: ok ? 'success' : 'blocked',
    message: '启动自检完成',
    cn_message: ok
      ? '启动自检通过：数据目录、素材目录、登录数据库和关键配置正常。'
      : `启动自检发现需要关注的问题：${warnings.join('；')}`,
    detail: {
      projects_dir: { path: config.projectsDir, ok: projectsDirOk },
      assets_dir: { path: config.assetsDir, ok: assetsDirOk },
      auth_db: { path: getAuthDbPath(), ok: authDbOk },
      api_keys: { missing: missingKeys },
      tasks: {
        pending: pendingTasks,
        running: runningTasks,
        failed: failedTasks,
        recovered_interrupted: recoveredInterruptedTasks,
      },
    },
  })
}
