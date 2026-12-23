// Print configuration only. Never write to a repository or edit user settings.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const [folder, format, reminder] = process.argv.slice(2)
if (
  !folder ||
  !['hooks', 'claude', 'codex'].includes(format) ||
  process.platform === 'win32'
) {
  console.error(
    'macOS/Linux: node scripts/config-example.mjs /path/to/project hooks|claude|codex [--remind]',
  )
  process.exit(1)
}
const project = fs.realpathSync(folder)
const node = process.execPath
const mcp = fileURLToPath(new URL('./mcp.mjs', import.meta.url))
const hook = fileURLToPath(new URL('./learning/hook.mjs', import.meta.url))
const args = [
  mcp,
  '--project',
  project,
  ...(process.argv.includes('--auto') ? ['--auto'] : []),
]
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
const print = (o) => console.log(JSON.stringify(o, null, 2))
if (!path.isAbsolute(project) || !fs.statSync(project).isDirectory())
  throw Error('Project directory not found')
if (format === 'hooks') {
  const command =
    [node, hook, project].map(quote).join(' ') +
    (process.argv.includes('--remind') ? ' --remind' : '')
  const group = [{ hooks: [{ type: 'command', command }] }]
  print({
    hooks: {
      UserPromptSubmit: group,
      ...(process.argv.includes('--remind') ? { Stop: group } : {}),
    },
  })
} else if (format === 'claude') {
  print({
    mcpServers: { 'duynhlab-kb': { type: 'stdio', command: node, args } },
  })
} else {
  console.log(
    '[mcp_servers.duynhlab-kb]\ncommand = ' +
      JSON.stringify(node) +
      '\nargs = ' +
      JSON.stringify(args),
  )
}
