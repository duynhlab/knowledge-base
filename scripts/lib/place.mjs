// Where a page belongs. The index, the sidebar and the docs server all ask
// here, so a folder means the same thing to each of them.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

export const shelves = JSON.parse(
  fs.readFileSync(
    fileURLToPath(new URL('../../knowledge/shelves.json', import.meta.url)),
    'utf8',
  ),
)
const guides = new Map(shelves.guides.topics.map((t) => [t.dir, t]))
const title = (key) =>
  key ? key[0].toUpperCase() + key.slice(1).replaceAll('-', ' ') : ''

// docs/<file> -> { shelf, topic, part, group }. A topic is a domain; a domain
// with more than one technology names each as a part, one folder down. A
// folder nobody has given a shelf is an error: a page must have a home before
// it is built.
export function place(file, strict = true) {
  const [top, second, ...rest] = file.replace(/^docs\//, '').split('/')
  const at = (shelf, topic = '', group = '', part = '') => ({
    shelf,
    topic,
    part,
    group,
  })
  if (second === undefined) return at('guides')
  if (top === '_templates') return at('templates')
  for (const shelf of ['runbooks', 'decisions']) {
    if (top !== shelves[shelf].dir) continue
    if (!rest.length) return at(shelf)
    if (!shelves[shelf].topics[second] && strict)
      throw Error(
        `No ${shelf} topic for ${file}: add it to knowledge/shelves.json`,
      )
    return at(shelf, second)
  }
  const topic = guides.get(top)
  if (!topic && strict)
    throw Error(
      `No topic for ${file}: add its folder to knowledge/shelves.json`,
    )
  if (rest.length && topic?.parts?.some((x) => x.dir === second))
    return at('guides', top, rest.length > 1 ? rest[0] : '', second)
  if (rest.length && topic?.parts && second !== 'diagrams' && strict)
    throw Error(
      `No part for ${file}: add docs/${top}/${second} to knowledge/shelves.json`,
    )
  return at('guides', top, rest.length ? second : '')
}
export const address = (file) =>
  '/docs/' +
  file
    .replace(/^docs\//, '')
    .replace(/(^|\/)README\.md$/i, '')
    .replace(/\.md$/, '') +
  '/'

const numbered = (file) => /\/\d\d-[^/]+\.md$/.test(file)
const number = (title) => +(title.match(/^(?:ADR|RFC)-(\d+)/)?.[1] ?? -1)
const status = ['proposed', 'provisional', 'accepted', 'implemented']

// The sidebar of every shelf, built from the catalog.
// A working tree may lack a page the order names: `strict` is for the site.
export function navigation(catalog, strict = true) {
  const item = (p, label) => ({
    file: p.file,
    url: p.url,
    label: label || p.title.split(/ — | – /)[0],
  })
  const byTitle = (a, b) => a.title.localeCompare(b.title)
  const hub = (dir) => catalog.find((p) => p.file === `docs/${dir}/README.md`)
  const runbooksOf = (dir, deep) =>
    Object.entries(shelves.runbooks.topics)
      .filter(
        ([, r]) => r.guide === dir || (deep && r.guide.startsWith(dir + '/')),
      )
      .map(([key, r]) => ({
        label: r.name + ' runbooks',
        url: `/docs/runbooks/${key}/`,
      }))
  // One folder of guides: its README, the pages it starts with, the rest, and
  // a group per sub-folder.
  const section = (dir, t, pages) => {
    const overview = hub(dir)
    if (!overview) {
      if (strict) throw Error('A topic needs a README.md: docs/' + dir)
      return undefined
    }
    const start = (t.start || [])
      .map((name) => {
        const page = pages.find((p) => p.file === `docs/${dir}/${name}.md`)
        if (!page && strict)
          throw Error(`Unknown start page in ${dir}: ${name}`)
        return page
      })
      .filter(Boolean)
    const root = pages
      .filter((p) => !p.group && p !== overview && !start.includes(p))
      .sort(byTitle)
    const groups = []
    if (start.length)
      groups.push({
        key: 'start',
        name: 'Start here',
        numbered: true,
        items: start.map((p) => item(p)),
      })
    if (root.length)
      groups.push({
        key: 'more',
        name: start.length ? 'More' : 'Guides',
        items: root.map((p) => item(p)),
      })
    for (const key of [
      ...new Set(pages.map((p) => p.group).filter(Boolean)),
    ].sort()) {
      const inside = pages.filter((p) => p.group === key)
      const lead = inside.find((p) => p.file === `docs/${dir}/${key}/README.md`)
      const chapters = inside.filter((p) => numbered(p.file))
      const others = inside
        .filter((p) => p !== lead && !numbered(p.file))
        .sort(byTitle)
      const name = shelves.guides.groups[key] || title(key)
      if (chapters.length) {
        groups.unshift({
          key,
          name,
          numbered: true,
          lead: lead && item(lead, 'Learning path'),
          items: chapters.map((p) => item(p)),
        })
        if (others.length)
          groups.push({
            key: key + '-more',
            name: name + ' extras',
            items: others.map((p) => item(p)),
          })
      } else
        groups.push({
          key,
          name,
          lead: lead && item(lead, 'Overview'),
          // A contract is found by its service, so the list reads as names.
          items: others.map((p) =>
            item(
              p,
              key === 'api' ? p.title.replace(/ (service )?API$/i, '') : '',
            ),
          ),
        })
    }
    return {
      key: t.dir,
      name: t.name,
      count: pages.length,
      overview: item(overview, 'Overview'),
      groups,
    }
  }
  const guideTopics = shelves.guides.topics.map((t) => {
    const pages = catalog.filter(
      (p) => p.shelf === 'guides' && p.topic === t.dir,
    )
    const own = section(
      t.dir,
      t,
      pages.filter((p) => !p.part),
    )
    if (!own) return undefined
    return {
      ...own,
      count: pages.length,
      parts: (t.parts || [])
        .map((part) => {
          const dir = t.dir + '/' + part.dir
          const made = section(
            dir,
            part,
            pages.filter((p) => p.part === part.dir),
          )
          return made && { ...made, related: runbooksOf(dir) }
        })
        .filter(Boolean),
      related: runbooksOf(t.dir, true),
    }
  })
  const runbookTopics = Object.entries(shelves.runbooks.topics).map(
    ([key, t]) => {
      const pages = catalog.filter(
        (p) => p.shelf === 'runbooks' && p.topic === key,
      )
      const overview = hub('runbooks/' + key)
      const rest = pages.filter((p) => p !== overview).sort(byTitle)
      const alerts = rest.filter(
        (p) => p.kind === 'Runbook' && /^[A-Z]/.test(p.file.split('/').pop()),
      )
      const procedures = rest.filter((p) => !alerts.includes(p))
      const [domain, sub] = (t.guide || '').split('/')
      const top = guideTopics.find((g) => g?.key === domain)
      const guide = sub ? top?.parts.find((x) => x.key === sub) : top
      return {
        key,
        name: t.name,
        count: pages.length,
        overview: overview && item(overview, 'Overview'),
        groups: [
          { key: 'alerts', name: 'Alerts', items: alerts.map((p) => item(p)) },
          {
            key: 'procedures',
            name: 'Procedures',
            items: procedures.map((p) => item(p)),
          },
        ].filter((g) => g.items.length),
        related: guide
          ? [{ label: guide.name + ' guides', url: guide.overview.url }]
          : [],
      }
    },
  )
  const decisionTopics = Object.entries(shelves.decisions.topics).map(
    ([key, t]) => {
      const pages = catalog.filter(
        (p) => p.shelf === 'decisions' && p.topic === key,
      )
      const overview = hub('decisions/' + key)
      const records = pages
        .filter((p) => p.kind === t.name && p.state !== 'Template')
        .sort((a, b) => number(b.title) - number(a.title))
      const open = records.filter((p) =>
        status.slice(0, 2).includes(p.lifecycle),
      )
      const settled = records.filter((p) =>
        status.slice(2).includes(p.lifecycle),
      )
      const past = records.filter(
        (p) => !open.includes(p) && !settled.includes(p),
      )
      const rest = pages
        .filter((p) => p !== overview && !records.includes(p))
        .sort(byTitle)
      return {
        key,
        name: t.name,
        count: records.length,
        overview: overview && item(overview, 'Index'),
        groups: [
          { key: 'open', name: 'Open', items: open.map((p) => item(p)) },
          {
            key: 'settled',
            name: 'Accepted',
            items: settled.map((p) => item(p)),
          },
          {
            key: 'past',
            name: 'Superseded or withdrawn',
            items: past.map((p) => item(p)),
          },
          {
            key: 'attached',
            name: 'Research and attachments',
            items: rest.map((p) => item(p)),
          },
        ].filter((g) => g.items.length),
        related: [],
      }
    },
  )
  // Guides beside the domains, not inside one: a file directly under docs/.
  // They are listed above the domains. The index of the shelf is its link.
  const beside = catalog
    .filter(
      (p) => p.shelf === 'guides' && !p.topic && p.file !== 'docs/README.md',
    )
    .sort(byTitle)
    .map((p) => item(p))
  const shelf = (key, topics, numbered, pages) => ({
    key,
    name: shelves[key].name,
    url: key === 'guides' ? '/docs/' : `/docs/${shelves[key].dir}/`,
    numbered,
    ...(pages && { pages }),
    topics,
  })
  return [
    shelf('guides', guideTopics.filter(Boolean), true, beside),
    shelf('runbooks', runbookTopics, false),
    shelf('decisions', decisionTopics, false),
  ]
}
