import { useState, useEffect, useRef } from 'react'
import { SlidersHorizontal, RotateCcw } from 'lucide-react'
export const defaults = { size: 100, opacity: 55, spacing: 100 }
export type Settings = typeof defaults
const keys = ['size', 'opacity', 'spacing'] as const
const fields = {
  size: ['Node size', 50, 180],
  opacity: ['Link opacity', 0, 100],
  spacing: ['Spacing', 70, 160],
} as const
const storage = 'kb.graph.display'
export function useTuning() {
  const [tuning, change] = useState(defaults)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storage) || 'null')
      if (
        saved &&
        keys.every(
          (k) =>
            Number.isFinite(saved[k]) &&
            saved[k] >= fields[k][1] &&
            saved[k] <= fields[k][2],
        )
      )
        change(saved)
    } catch {}
  }, [])
  function set(t: Settings) {
    change(t)
    try {
      localStorage.setItem(storage, JSON.stringify(t))
    } catch {}
  }
  return { tuning, set }
}
export function GraphTuning({ tuning, set }: ReturnType<typeof useTuning>) {
  const box = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node))
        box.current.open = false
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  return (
    <details
      className="tune"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape') box.current!.open = false
      }}
    >
      <summary aria-label="Display settings">
        <SlidersHorizontal size={15} /> Display
      </summary>
      <div>
        {keys.map((k) => (
          <div key={k}>
            <label htmlFor={'range-' + k}>
              {fields[k][0]}
              <output>{tuning[k]}%</output>
            </label>
            <input
              id={'range-' + k}
              type="range"
              value={tuning[k]}
              min={fields[k][1]}
              max={fields[k][2]}
              step={5}
              onChange={(e) => set({ ...tuning, [k]: Number(e.target.value) })}
            />
          </div>
        ))}
        <button onClick={() => set(defaults)}>
          <RotateCcw size={13} /> Restore defaults
        </button>
      </div>
    </details>
  )
}
