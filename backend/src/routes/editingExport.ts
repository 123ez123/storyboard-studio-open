import type { FastifyInstance } from 'fastify'
import { buildEditingPackage, saveEditingPackage } from '../services/editingPackage.js'
import { requireReviewer } from '../services/shotLockGuard.js'
import { recordSystemLog } from '../services/systemLog.js'

interface ExportEditingPackageBody {
  mode?: 'download' | 'save'
  save_path?: string
  duration_seconds?: number
}

function contentDispositionFileName(fileName: string) {
  return `attachment; filename="${encodeURIComponent(fileName)}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
}

export async function editingExportRoutes(fastify: FastifyInstance) {
  fastify.post<{ Params: { id: string }; Body: ExportEditingPackageBody }>(
    '/projects/:id/export/editing-package',
    async (request, reply) => {
      const user = requireReviewer(request, reply)
      if (!user) return reply

      try {
        if (request.body?.mode === 'save') {
          const saved = await saveEditingPackage(request.params.id, {
            savePath: request.body.save_path,
            durationSeconds: request.body.duration_seconds,
          })
          recordSystemLog({
            request,
            user,
            level: 'info',
            category: 'system',
            action: 'export_editing_package',
            result: 'success',
            project_id: request.params.id,
            message: '导出剪辑交接包成功',
            cn_message: `${user.name} 导出了达芬奇剪辑交接包。`,
            detail: { mode: 'save', file_path: saved.filePath, directory_path: saved.directoryPath, ...saved.summary },
          })
          return saved
        }

        const built = await buildEditingPackage(request.params.id, {
          durationSeconds: request.body?.duration_seconds,
        })
        recordSystemLog({
          request,
          user,
          level: 'info',
          category: 'system',
          action: 'export_editing_package',
          result: 'success',
          project_id: request.params.id,
          message: '下载剪辑交接包成功',
          cn_message: `${user.name} 下载了达芬奇剪辑交接包。`,
          detail: { mode: 'download', ...built.summary },
        })
        return reply
          .header('Content-Type', 'application/zip')
          .header('Content-Disposition', contentDispositionFileName(built.fileName))
          .send(built.zip)
      } catch (err) {
        const message = err instanceof Error ? err.message : '导出剪辑包失败'
        recordSystemLog({
          request,
          user,
          level: 'error',
          category: 'system',
          action: 'export_editing_package',
          result: 'failed',
          project_id: request.params.id,
          message: '导出剪辑交接包失败',
          raw_error: err,
        })
        return reply.code(400).send({ error: 'EXPORT_EDITING_PACKAGE_FAILED', message })
      }
    }
  )
}
