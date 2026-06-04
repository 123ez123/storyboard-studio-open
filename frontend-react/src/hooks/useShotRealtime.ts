import { useEffect } from 'react'
import type { QueryClient } from '@tanstack/react-query'

function buildEventsUrl(projectId: string) {
  const url = new URL('/events', window.location.origin)
  url.searchParams.set('project', projectId)
  return url.toString()
}

export function useShotRealtime(queryClient: QueryClient, projectId: string, shotId: string) {
  useEffect(() => {
    if (!projectId || !shotId) return
    const es = new EventSource(buildEventsUrl(projectId))

    const refreshShot = () => {
      queryClient.invalidateQueries({ queryKey: ['shot', projectId, shotId] })
    }
    const refreshState = () => {
      queryClient.invalidateQueries({ queryKey: ['shot-state', projectId, shotId] })
    }
    const refreshComments = () => {
      queryClient.invalidateQueries({ queryKey: ['comments', projectId, shotId] })
    }
    const refreshTasks = () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', projectId, shotId] })
    }

    es.addEventListener('shot:updated', refreshShot)
    es.addEventListener('task:queued', refreshTasks)
    es.addEventListener('task:running', refreshTasks)
    es.addEventListener('task:progress', refreshTasks)
    es.addEventListener('task:done', () => {
      refreshTasks()
      refreshShot()
    })
    es.addEventListener('task:failed', refreshTasks)
    es.addEventListener('task:cancelled', refreshTasks)
    es.addEventListener('shot:state-updated', refreshState)
    es.addEventListener('shot:comment-created', refreshComments)

    es.onerror = () => {
      es.close()
    }

    return () => es.close()
  }, [projectId, queryClient, shotId])
}
