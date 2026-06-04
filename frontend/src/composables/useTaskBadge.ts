import { computed } from 'vue'
import { useTaskStore } from '@/stores/taskStore'

export function useTaskBadge(shotId: string) {
  const taskStore = useTaskStore()
  const task = computed(() => taskStore.getTaskByShotId(shotId))

  const label = computed(() => {
    if (!task.value) return ''
    if (task.value.status === 'pending') return '排队中'
    if (task.value.status === 'running') return `${Math.max(1, Math.round(task.value.progress))}%`
    return '失败'
  })

  return {
    task,
    label,
  }
}
