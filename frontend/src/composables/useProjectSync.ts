import { onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '@/stores/projectStore'
import { useTaskStore } from '@/stores/taskStore'
import type { TaskEventPayload } from '@/types'

function buildEventsUrl(projectId: string) {
  const url = new URL('/events', window.location.origin)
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
