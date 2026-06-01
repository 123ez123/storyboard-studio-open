import axios from 'axios'

const client = axios.create({
  baseURL: '/api',
  timeout: 300000,
  headers: { 'Content-Type': 'application/json' },
})

function friendlyApiMessage(data: any, fallback: string) {
  const code = data?.error
  const message = data?.message ?? fallback
  if (code === 'SHOT_LOCKED' || code === 'LOCK_OWNED_BY_OTHER') {
    const lockName = data?.lock?.user_name
    return lockName
      ? `这个镜头正在由 ${lockName} 编辑。请等待对方退出，或让管理员强制释放占用。`
      : '这个镜头正在被其他人编辑。请等待对方退出，或让管理员强制释放占用。'
  }
  if (code === 'SHOT_LOCK_REQUIRED') {
    return '请先进入精修页占用这个镜头，再保存、生成或提交。'
  }
  if (code === 'SHOT_APPROVED_LOCKED') {
    return '这个镜头已经导演通过，制作人员不能继续修改。'
  }
  if (code === 'NOT_ASSIGNEE') {
    return '这个镜头不是分配给你的任务，只能查看，不能保存。'
  }
  return message
}

client.interceptors.request.use((config) => {
  const token = localStorage.getItem('storyboard_auth_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

client.interceptors.response.use(
  (res) => res,
  (err) => {
    const data = err.response?.data
    const msg = friendlyApiMessage(data, err.message ?? '请求失败')
    const apiError = Object.assign(new Error(msg), {
      status: err.response?.status,
      code: data?.error,
      lock: data?.lock,
    })
    return Promise.reject(apiError)
  }
)

export default client
