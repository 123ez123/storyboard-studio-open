import { onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import type { TaskEventPayload } from '@/types'

function buildEventsUrl(projectId: string) {
  // 后端事件流挂在 /api/events；这里接错会导致生成完成后前端收不到刷新通知。
  const url = new URL('/api/events', window.location.origin)
  url.searchParams.set('project', projectId)
  return url.toString()
}

export function useProjectSync(projectId: string) {
  const store = useProjectStore()
  const taskStore = useTaskStore()
  let es: EventSource | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  function handleTaskEvent(e: MessageEvent) {
    const payload = JSON.parse(e.data) as TaskEventPayload
    taskStore.applyTaskEvent(payload)
    if (payload.status === 'done' && payload.shot_id) {
      // 任务完成时主动刷新一次镜头，避免只依赖 shot:updated 事件造成新图不自动出现。
      store.refreshShot(projectId, payload.shot_id)
    }
  }

  function handleTaskFailed(e: MessageEvent) {
    handleTaskEvent(e)
    const payload = JSON.parse(e.data) as TaskEventPayload
    window.dispatchEvent(new CustomEvent('storyboard-task-failed', { detail: payload }))
  }

  function connect() {
    taskStore.setProject(projectId)
    taskStore.syncProjectTasks(projectId)
    es = new EventSource(buildEventsUrl(projectId))

    es.addEventListener('shot:created', () => {
      store.fetchProject(projectId)
    })

    es.addEventListener('shot:updated', (e: MessageEvent) => {
      const { shot_id } = JSON.parse(e.data) as { shot_id: string }
      store.refreshShot(projectId, shot_id)
    })

    es.addEventListener('shot:deleted', (e: MessageEvent) => {
      const { shot_id } = JSON.parse(e.data) as { shot_id: string }
      store.removeShotLocally(shot_id)
    })

    es.addEventListener('project:reloaded', () => {
      store.fetchProject(projectId)
    })

    es.addEventListener('task:queued', handleTaskEvent)
    es.addEventListener('task:running', handleTaskEvent)
    es.addEventListener('task:progress', handleTaskEvent)
    es.addEventListener('task:done', handleTaskEvent)
    es.addEventListener('task:failed', handleTaskFailed)
    es.addEventListener('task:cancelled', handleTaskEvent)

    es.onerror = () => {
      es?.close()
      reconnectTimer = setTimeout(connect, 3000)
    }
  }

  onMounted(connect)

  onUnmounted(() => {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    es?.close()
    taskStore.setProject(null)
  })
}
