import type { Settings } from './GraphTuning'
import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Maximize } from 'lucide-react'
import graph from '../../.generated/graph.json'
import catalog from '../../.generated/catalog.json'

export const palette: Record<string, string> = {
  Platform: '#008d83',
  API: '#7068d9',
  Data: '#1e8ed6',
  Security: '#d78528',
  Operations: '#0aaa88',
  Observability: '#c05a98',
  ADR: '#ed765a',
  RFC: '#697c9c',
}
const origin = () => ({ x: 0, y: 0, yaw: 0, pitch: 0, k: 1 })
type Props = {
  tuning: Settings
  ids: number[]
  edges: number[][]
  focus: number
  three: boolean
  select: (id: number) => void
}

export function GraphCanvas({
  tuning,
  ids,
  edges,
  focus,
  three,
  select,
}: Props) {
  const display = useRef(tuning)
  const update = useRef(() => {})
  useEffect(() => {
    display.current = tuning
    update.current()
  }, [tuning])
  const canvas = useRef<HTMLCanvasElement>(null)
  const control = useRef<(n: number) => void>(() => {})
  const [tip, setTip] = useState<{ title: string; x: number; y: number }>()
  useEffect(() => {
    setTip(undefined)
    const el = canvas.current!,
      ctx = el.getContext('2d')!
    const view = origin()
    let W = 0,
      H = 0,
      hover = -1,
      frame = 0
    let drag: { x: number; y: number; moved: boolean; rotate: boolean } | null =
      null
    const { nodes } = graph
    const points = ids.map((i, j) => {
      const n = nodes[i]
      let [x, y, z] = three ? n.space : n.flat
      if (!three && focus >= 0 && ids.length <= 50) {
        const order = j - (j > ids.indexOf(focus) ? 1 : 0)
        const angle = (2 * Math.PI * order) / Math.max(1, ids.length - 1) - 0.5
        const r =
          i === focus ? 0 : 152 + (ids.length > 15 ? (order % 2) * 85 : 0)
        x = r * Math.cos(angle)
        y = r * Math.sin(angle)
      }
      return {
        i,
        x,
        y,
        z,
        r: Math.min(10, 2.7 + Math.sqrt(n.degree) * 0.63),
        sx: 0,
        sy: 0,
        depth: 0,
        size: 0,
      }
    })
    const byId = new Map(points.map((p) => [p.i, p]))
    const minX = Math.min(...points.map((p) => p.x)),
      maxX = Math.max(...points.map((p) => p.x))
    const minY = Math.min(...points.map((p) => p.y)),
      maxY = Math.max(...points.map((p) => p.y))
    const cx = (minX + maxX) / 2 || 0,
      cy = (minY + maxY) / 2 || 0
    function paint() {
      frame = 0
      ctx.clearRect(0, 0, W, H)
      if (!points.length) return
      const { size, opacity, spacing } = display.current
      const dark = document.documentElement.dataset.dark === 'true'
      const active = hover >= 0 ? hover : focus
      const neighbors = new Set([active])
      const scale =
        (Math.min(
          (W - 65) / Math.max(120, maxX - minX),
          (H - 70) / Math.max(120, maxY - minY),
        ) *
          view.k *
          spacing) /
        100
      const ax = Math.cos(view.yaw),
        bx = Math.sin(view.yaw),
        ay = Math.cos(view.pitch),
        by = Math.sin(view.pitch)
      for (const p of points) {
        const x = p.x - cx,
          y = p.y - cy,
          d = x * bx + p.z * ax
        p.depth = y * by + d * ay
        const perspective = three ? 1050 / (1050 - p.depth) : 1
        p.sx = W / 2 + view.x + (x * ax - p.z * bx) * scale * perspective
        p.sy = H / 2 + view.y + (y * ay - d * by) * scale * perspective
        p.size =
          ((p.r * size) / 100) *
          (p.i === hover ? 1.36 : 1) *
          perspective *
          Math.min(2.6, Math.sqrt(view.k)) *
          Math.min(1, W / 690 + 0.12)
      }
      points.sort((a, b) => a.depth - b.depth)
      const highlighted: number[][] = []
      ctx.beginPath()
      for (const [a, b] of edges) {
        if (active === a || active === b) {
          highlighted.push([a, b])
          neighbors.add(a)
          neighbors.add(b)
          continue
        }
        const u = byId.get(a)!,
          v = byId.get(b)!
        ctx.moveTo(u.sx, u.sy)
        ctx.lineTo(v.sx, v.sy)
      }
      ctx.strokeStyle = dark ? '#a1c9d7' : '#567787'
      ctx.globalAlpha =
        ((active >= 0
          ? 0.038
          : Math.min(0.46, (1040 / (edges.length + 1)) * 0.5)) *
          opacity) /
        100
      ctx.lineWidth = 0.8
      ctx.stroke()
      for (const [a, b] of highlighted) {
        const u = byId.get(a)!,
          v = byId.get(b)!
        ctx.globalAlpha = hover >= 0 ? 0.82 : 0.66
        ctx.strokeStyle = palette[nodes[a].group]
        ctx.lineWidth = 1.3
        ctx.beginPath()
        ctx.moveTo(u.sx, u.sy)
        ctx.lineTo(v.sx, v.sy)
        ctx.stroke()
        if (highlighted.length < 60) {
          const ang = Math.atan2(v.sy - u.sy, v.sx - u.sx)
          ctx.save()
          ctx.translate(v.sx, v.sy)
          ctx.rotate(ang)
          ctx.beginPath()
          ctx.moveTo(-v.size - 2, 0)
          ctx.lineTo(-v.size - 7, 3)
          ctx.lineTo(-v.size - 7, -3)
          ctx.fillStyle = ctx.strokeStyle
          ctx.fill()
          ctx.restore()
        }
      }
      for (const { i, sx, sy, size, depth } of points) {
        ctx.globalAlpha =
          active >= 0 && !neighbors.has(i)
            ? 0.18
            : three
              ? Math.max(0.4, 0.85 + depth / 600)
              : 1
        ctx.fillStyle = palette[nodes[i].group]
        ctx.beginPath()
        ctx.arc(sx, sy, size, 0, Math.PI * 2)
        ctx.fill()
        ctx.lineWidth = 1
        ctx.strokeStyle = dark ? '#102828' : '#fff'
        ctx.stroke()
        if (i === active || i === focus) {
          ctx.beginPath()
          ctx.arc(sx, sy, size + 4, 0, Math.PI * 2)
          ctx.strokeStyle = ctx.fillStyle
          ctx.lineWidth = 2
          ctx.stroke()
        }
      }
      ctx.globalAlpha = 1
      const labelRects: number[][] = []
      const visible = points
        .filter((p) => active < 0 || neighbors.has(p.i))
        .sort(
          (a, b) =>
            Number(b.i === active) - Number(a.i === active) || b.r - a.r,
        )
      for (const { i, sx, sy, size } of visible) {
        if (
          labelRects.length >
            Math.min(44, (W < 560 ? 3 : 10) * view.k + W / 320) ||
          sx < 0 ||
          sx > W ||
          sy < 30 ||
          sy > H
        )
          continue
        const t = catalog[i].title.split(/ — | – /)[0]
        const label = t.length > 27 ? t.slice(0, 25) + '…' : t
        ctx.font = '600 11px system-ui'
        const width = ctx.measureText(label).width + 14
        const x = Math.max(3, Math.min(W - width - 3, sx - width / 2)),
          y = sy - size - 25
        if (
          labelRects.some(
            ([a, b, w]) =>
              Math.abs(b - y) < 29 && a < x + width + 8 && x < a + w + 8,
          )
        )
          continue
        labelRects.push([x, y, width])
        ctx.fillStyle = dark ? '#14252bf2' : '#ffffffee'
        ctx.strokeStyle = dark ? '#335053' : '#d8e4e6'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect(x, y, width, 20, 5)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = dark ? '#e1f5f3' : '#233c44'
        ctx.fillText(label, x + 7, y + 14)
      }
    }
    function redraw() {
      if (!frame) frame = requestAnimationFrame(paint)
    }
    function zoom(n: number, x = W / 2, y = H / 2) {
      const k = Math.max(0.35, Math.min(8, view.k * n)),
        ratio = k / view.k
      view.x = (view.x - x + W / 2) * ratio + x - W / 2
      view.y = (view.y - y + H / 2) * ratio + y - H / 2
      view.k = k
      redraw()
    }
    control.current = (n) => {
      if (n) zoom(n)
      else {
        Object.assign(view, origin())
        redraw()
      }
    }
    update.current = redraw
    const resize = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio)
      W = el.clientWidth
      H = el.clientHeight
      el.width = W * dpr
      el.height = H * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      redraw()
    })
    resize.observe(el)
    const theme = new MutationObserver(redraw)
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-dark'],
    })
    function hit(e: PointerEvent) {
      let d = Infinity,
        id = -1
      for (const p of points) {
        const dist = Math.hypot(p.sx - e.offsetX, p.sy - e.offsetY)
        if (dist <= p.size + 5 && dist < d) {
          d = dist
          id = p.i
        }
      }
      return id
    }
    function clear() {
      hover = -1
      setTip(undefined)
      redraw()
    }
    el.onpointerdown = (e) => {
      el.setPointerCapture(e.pointerId)
      drag = {
        x: e.clientX,
        y: e.clientY,
        moved: false,
        rotate: three && !e.shiftKey,
      }
      clear()
    }
    el.onpointermove = (e) => {
      if (drag) {
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return
        drag.moved = true
        drag.x = e.clientX
        drag.y = e.clientY
        if (drag.rotate) {
          view.yaw += dx * 0.009
          view.pitch -= dy * 0.009
        } else {
          view.x += dx
          view.y += dy
        }
        redraw()
        return
      }
      const next = hit(e)
      el.style.cursor = next < 0 ? 'grab' : 'pointer'
      if (next === hover) return
      hover = next
      setTip(
        next < 0
          ? undefined
          : {
              title: catalog[next].title,
              x: Math.min(W - 250, Math.max(5, e.offsetX + 12)),
              y: Math.max(4, e.offsetY - 68),
            },
      )
      redraw()
    }
    el.onpointerup = (e) => {
      const id = hit(e)
      if (drag && !drag.moved && id >= 0) select(id)
      drag = null
      clear()
    }
    el.onpointercancel = () => {
      drag = null
      clear()
    }
    el.onpointerleave = clear
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoom(Math.exp(-e.deltaY * 0.0018), e.offsetX, e.offsetY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      theme.disconnect()
      cancelAnimationFrame(frame)
      el.removeEventListener('wheel', wheel)
      el.onpointerdown =
        el.onpointerup =
        el.onpointermove =
        el.onpointerleave =
        el.onpointercancel =
          null
    }
  }, [ids, edges, three, focus, select])
  return (
    <div className="plot">
      <canvas
        ref={canvas}
        aria-label="Document connections. Use Find a page to select by title."
      />
      {tip && (
        <div className="plot-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.title}
        </div>
      )}
      {!ids.length && (
        <div className="empty-plot">No pages match these filters.</div>
      )}
      <div className="plot-buttons">
        {(
          [
            [Plus, 1.3, 'Zoom in'],
            [Minus, 1 / 1.3, 'Zoom out'],
            [Maximize, 0, 'Fit graph'],
          ] as const
        ).map(([Icon, n, name]) => (
          <button
            key={name}
            aria-label={name}
            title={name}
            onClick={() => control.current(n)}
          >
            <Icon size={16} />
          </button>
        ))}
      </div>
      <span className="hint">
        {three ? 'Drag to rotate · Shift + drag to pan' : 'Drag to pan'} ·
        Scroll to zoom
      </span>
    </div>
  )
}
