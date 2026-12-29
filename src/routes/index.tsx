import { createFileRoute } from '@tanstack/react-router'
import {
  ArrowUpRight,
  ArrowRight,
  Network,
  Database,
  Activity,
  Workflow,
  ShieldCheck,
  Braces,
} from 'lucide-react'
import catalog from '../../.generated/nav.json'
export const Route = createFileRoute('/')({ component: Home })
const sections = [
  [
    'Platform & GitOps',
    'Follow a change from Git to a running workload',
    'platform',
    Network,
  ],
  [
    'Observability',
    'Metrics, logs, traces and incident response',
    'observability',
    Activity,
  ],
  [
    'PostgreSQL',
    'Internals, pooling, backups and recovery',
    'databases/postgresql',
    Database,
  ],
  [
    'Services & APIs',
    'HTTP and gRPC contracts of every service',
    'services',
    Braces,
  ],
  [
    'Security & identity',
    'Authentication, secrets and admission policies',
    'security',
    ShieldCheck,
  ],
  [
    'Design decisions',
    'Architecture records and proposals',
    'decisions',
    Workflow,
  ],
] as const
function Home() {
  return (
    <main className="home">
      <section className="intro">
        <div>
          <label>DUYNHLAB / KNOWLEDGE BASE</label>
          <h1>
            Platform engineering<span>.</span>
          </h1>
          <p>
            Follow a learning path, investigate an alert or trace a design
            decision. Each guide uses examples from a working Kubernetes lab.
          </p>
          <div className="buttons">
            <a className="primary" href="/docs/">
              Explore modules <ArrowRight size={16} />
            </a>
            <a href="https://github.com/duynhlab/homelab">
              Lab repository <ArrowUpRight size={16} />
            </a>
          </div>
        </div>
        <svg
          className="hero"
          viewBox="0 0 390 285"
          role="img"
          aria-label="Isometric diagram of the edge, service and data layers"
        >
          <defs>
            <pattern
              id="dots"
              width="15"
              height="15"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="1" fill="currentColor" opacity=".22" />
            </pattern>
          </defs>
          <rect fill="url(#dots)" width="390" height="285" />
          {[2, 1, 0].map((i) => (
            <g key={i} transform={'translate(12 ' + (i * 57 + 12) + ')'}>
              <path
                d="M25 67 L147 7 L269 67 V80 L147 141 L25 80Z"
                fill={['#088679', '#284344', '#578a83'][i]}
                stroke="#0f5756"
                strokeLinejoin="round"
              />
              <path
                d="M25 67 L147 7 L269 67 L147 128Z"
                fill={['#81ead2', '#c5e6e0', '#edf6ed'][i]}
                stroke="#0f5756"
              />
              {i === 0 &&
                [0, 1, 2].map((x) => (
                  <path
                    key={x}
                    d={
                      'M' +
                      (77 + 25 * x) +
                      ' ' +
                      (67 + 12 * x) +
                      ' l68 -34 19 10 -68 34Z'
                    }
                    fill="#0c746c"
                  />
                ))}
              <circle cx="244" cy="86" r="2.6" fill="white" />
              <path d="M257 77 h30" stroke="currentColor" />
              <text
                x="295"
                y="81"
                fill="currentColor"
                fontSize="12"
                fontFamily="monospace"
              >
                {['EDGE', 'SERVICES', 'DATA'][i]}
              </text>
            </g>
          ))}
        </svg>
      </section>
      <div className="sectiontitle">
        <h2>Featured topics</h2>
        <a href="/docs/">All modules →</a>
      </div>
      <div className="grid">
        {sections.map(([title, desc, slug, Icon]) => (
          <a key={slug} href={'/docs/' + slug + '/'}>
            <Icon size={22} />
            <small>
              {
                catalog.filter((p) => p.url.startsWith('/docs/' + slug + '/'))
                  .length
              }{' '}
              pages
            </small>
            <h3>{title}</h3>
            <p>{desc}</p>
          </a>
        ))}
      </div>
      <footer>
        <span>For AI assistants</span>
        <a href="/llms.txt">llms.txt ↗</a>
        <a href="/catalog.json">JSON index ↗</a>
        <a href="/raw/docs/README.md">Markdown ↗</a>
      </footer>
    </main>
  )
}
