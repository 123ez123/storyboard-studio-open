import type { FastifyInstance } from 'fastify'
import fs from 'fs/promises'
import nodefs from 'fs'
import path from 'path'

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])

export async function filesRoutes(fastify: FastifyInstance) {
  // 浏览本地文件夹，返回图片文件列表
  fastify.get<{ Querystring: { path: string } }>('/files/browse', async (request, reply) => {
    const folderPath = request.query.path
    if (!folderPath) {
      return reply.code(400).send({ error: 'MISSING_PATH', message: '缺少 path 参数' })
    }

    try {
      const entries = await fs.readdir(folderPath, { withFileTypes: true })
      const images = entries
        .filter(e => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()))
        .map(e => ({
          name: e.name,
          path: path.join(folderPath, e.name).replace(/\\/g, '/'),
        }))
      return images
    } catch {
      return reply.code(400).send({ error: 'INVALID_PATH', message: '路径不存在或无法访问' })
    }
  })

  // 直接读取并返回本地图片文件（用于缩略图预览）
  fastify.get<{ Querystring: { path: string } }>('/files/image', async (request, reply) => {
    const filePath = request.query.path
    if (!filePath) {
      return reply.code(400).send({ error: 'MISSING_PATH', message: '缺少 path 参数' })
    }

    const ext = path.extname(filePath).toLowerCase()
    if (!IMAGE_EXTS.has(ext)) {
      return reply.code(400).send({ error: 'NOT_IMAGE', message: '不是支持的图片格式' })
    }

    if (!nodefs.existsSync(filePath)) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: '文件不存在' })
    }

    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.png': 'image/png', '.webp': 'image/webp',
      '.gif': 'image/gif', '.bmp': 'image/bmp',
    }
    const buffer = await fs.readFile(filePath)
    reply.header('Content-Type', mimeMap[ext] ?? 'image/png')
    return reply.send(buffer)
  })
}
