import { useEffect, useState } from 'react'
const key = 'duynhlab.read.v1'
function load(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(data) ? data.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
export function useReading(file: string) {
  const [read, set] = useState<string[]>([])
  useEffect(() => {
    const sync = () => set(load())
    sync()
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  function mark(done: boolean) {
    const files = new Set(load())
    if (done) files.add(file)
    else files.delete(file)
    set([...files])
    try {
      localStorage.setItem(key, JSON.stringify([...files]))
    } catch {}
  }
  return { read, mark, done: read.includes(file) }
}
