const chains = new Map<string, Promise<void>>()

export async function withWriteLock<T>(key: string, action: () => Promise<T>): Promise<T> {
  const previous = chains.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const chained = previous.then(() => current, () => current)
  chains.set(key, chained)

  await previous.catch(() => undefined)
  try {
    return await action()
  } finally {
    release()
    if (chains.get(key) === chained) {
      chains.delete(key)
    }
  }
}
