import axios from 'axios'

export const api = axios.create({
  baseURL: '/api',
  timeout: 300000,
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const userId = localStorage.getItem('storyboard_user_id')
  if (userId) config.headers['x-user-id'] = userId
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const msg = err.response?.data?.message ?? err.message ?? '请求失败'
    return Promise.reject(new Error(msg))
  },
)
