import { useEffect, useState } from 'react'
export type Evidence = {
  topic: string
  id: string
  target: string
  finding: string
  evidence: string
  nextCheck: string
}
export type Note = Evidence & {
  status: string
  created: number
  origin: string
}
export type Change = Evidence & {
  state: string
  at: number
  seq: number
  excerpt: number
  replaced?: string
}
export type ProjectData = {
  summary?: { summary: string; verify: string; ids: string[]; time: number }
  enabled: true
  project: string
  client: string
  projectId: string
  projects: { id: string; name: string }[]
  groups: { topic: string; action: string; items: Note[] }[]
  history: Change[]
}
const key = 'kb.local.project'
function selected() {
  try {
    return sessionStorage.getItem(key) || ''
  } catch {
    return ''
  }
}
export function useNotebook() {
  const [data, set] = useState<ProjectData | { enabled: false } | null>(null)
  const [error, fail] = useState(false)
  const [project, choose] = useState<string | null>(null)
  function change(id: string) {
    set(null)
    try {
      sessionStorage.setItem(key, id)
    } catch {}
    choose(id)
  }
  useEffect(() => {
    if (!import.meta.env.DEV) return
    let active = true,
      loading = false
    const controller = new AbortController()
    async function load() {
      if (loading) return
      loading = true
      try {
        const id = project ?? selected()
        const response = await fetch('/__local/kb', {
          method: 'POST',
          cache: 'no-store',
          signal: controller.signal,
          headers: { 'x-kb-local': '1', ...(id ? { 'x-kb-project': id } : {}) },
        })
        if (!active) return
        if (response.status === 404 && id) {
          change('')
          return
        }
        if (!response.ok) throw Error()
        const d = await response.json()
        if (active) {
          set(d)
          fail(false)
        }
      } catch {
        if (active) {
          set(null)
          fail(true)
        }
      } finally {
        loading = false
      }
    }
    load()
    const interval = setInterval(() => {
      if (!document.hidden) load()
    }, 7000)
    window.addEventListener('focus', load)
    return () => {
      active = false
      clearInterval(interval)
      controller.abort()
      window.removeEventListener('focus', load)
    }
  }, [project])
  return {
    data: data?.enabled ? data : null,
    disabled: data?.enabled === false,
    error,
    change,
  }
}
