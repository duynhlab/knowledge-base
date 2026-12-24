// Resolve graph positions once per index, never on the UI thread.
import {
  forceSimulation,
  forceX,
  forceY,
  forceZ,
  forceManyBody,
  forceCollide,
  forceLink,
} from 'd3-force-3d'
const anchors = {
  Platform: [-52, -60, 45],
  API: [-213, -126, -74],
  Data: [-228, 75, 112],
  Security: [-74, 173, -115],
  Operations: [213, 33, 80],
  Observability: [132, -151, -43],
  ADR: [-40, -201, 100],
  RFC: [94, 184, -52],
}
function area(p) {
  if (p.shelf === 'runbooks') return 'Operations'
  if (p.shelf === 'decisions') return p.topic === 'rfc' ? 'RFC' : 'ADR'
  if (p.topic === 'security') return 'Security'
  if (['postgresql', 'clickhouse', 'caching'].includes(p.topic)) return 'Data'
  if (['services', 'workflows'].includes(p.topic)) return 'API'
  if (['observability', 'reliability'].includes(p.topic)) return 'Observability'
  return 'Platform'
}
export function graph(catalog, incoming) {
  const ids = new Map(catalog.map((p, i) => [p.file, i]))
  const nodes = catalog.map((p, i) => ({ group: area(p), degree: 0, i }))
  const edges = []
  for (const [file, from] of incoming)
    for (const f of from) {
      const a = ids.get(f),
        b = ids.get(file)
      nodes[a].degree++
      nodes[b].degree++
      edges.push([a, b])
    }
  const links = edges.map(([source, target]) => ({ source, target }))
  function simulate(dim) {
    const points = nodes.map((n) => ({ ...n }))
    const sim = forceSimulation(points, dim)
      .stop()
      .force('x', forceX((n) => anchors[n.group][0]).strength(0.25))
      .force('y', forceY((n) => anchors[n.group][1]).strength(0.25))
      .force('charge', forceManyBody().strength(-12).distanceMax(110))
      .force(
        'collision',
        forceCollide((n) => 5 + Math.min(9, Math.sqrt(n.degree) * 0.66)),
      )
      .force(
        'links',
        forceLink(links.map((l) => ({ ...l })))
          .distance(30)
          .strength(
            (l) =>
              (l.source.group === l.target.group ? 0.43 : 0.042) /
              Math.sqrt(Math.max(l.source.degree, l.target.degree)),
          ),
      )
    if (dim === 3)
      sim.force('z', forceZ((n) => anchors[n.group][2]).strength(0.18))
    sim.tick(145)
    return points.map((p) => [
      Math.round(p.x),
      Math.round(p.y),
      Math.round(p.z || 0),
    ])
  }
  const flat = simulate(2),
    space = simulate(3)
  return {
    edges,
    nodes: nodes.map(({ group, degree }, i) => ({
      group,
      degree,
      flat: flat[i],
      space: space[i],
    })),
  }
}
