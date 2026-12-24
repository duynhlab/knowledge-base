// Which revision of the docs a folder holds: the commit of the repository
// around it, its branch, and whether the docs differ from that commit.
import { execFileSync } from 'node:child_process'

export function revision(dir, docs = 'docs') {
  const git = (...args) => {
    try {
      return execFileSync('git', ['-C', dir, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    } catch {
      return ''
    }
  }
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  return {
    // An SSH remote, host alias included, becomes its web address.
    repository: git('remote', 'get-url', 'origin')
      .replace(/^(ssh:\/\/)?git@[^:/]+[:/]/, 'https://github.com/')
      .replace(/\.git$/, ''),
    ref: git('rev-parse', 'HEAD') || 'unknown',
    // CI checks out a commit, not a branch.
    branch:
      !branch || branch === 'HEAD'
        ? process.env.GITHUB_HEAD_REF ||
          process.env.GITHUB_REF_NAME ||
          'unknown'
        : branch,
    uncommitted: Boolean(git('status', '--porcelain', '--', docs)),
  }
}
