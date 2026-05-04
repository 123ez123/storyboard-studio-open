import { onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '@/stores/projectStore'

export function useProjectSync(projectId: string) {
  const store = useProjectStore()
  let es: EventSource | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null

  function connect() {
    es = new EventSource(`/api/events?project=${projectId}`)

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

    es.onerror = () => {
      es?.close()
      // 断线后 3 秒重连
      reconnectTimer = setTimeout(connect, 3000)
    }
  }

  onMounted(connect)

  onUnmounted(() => {
    if (reconnectTimer) clearTimeout(reconnectTimer)
    es?.close()
  })
}
