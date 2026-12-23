import { useState } from 'react'
import catalog from '../../.generated/catalog.json'
import incoming from '../../.generated/incoming.json'
const lookup = new Map(catalog.map((p) => [p.file, p]))
export function Connections({
  file,
  links,
}: {
  file: string
  links: string[]
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const sources = (incoming as Record<string, string[]>)[file] || []
  const matches = (a: string[]) =>
    a.filter((f) =>
      (lookup.get(f)?.title + ' ' + f)
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
  const columns = [matches(sources), matches(links)]
  if (!sources.length && !links.length) return null
  return (
    <details
      className="connections"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        Related pages · {sources.length} incoming · {links.length} outgoing
      </summary>
      {open && (
        <>
          <input
            placeholder="Filter connections"
            aria-label="Filter connections"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="edges">
            {columns.map((files, i) => (
              <div key={i}>
                <label>
                  {i ? 'Links to' : 'Linked from'} · {files.length}
                </label>
                {files.map((f) => (
                  <a key={f} href={lookup.get(f)?.url}>
                    {lookup.get(f)?.title}
                  </a>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </details>
  )
}
