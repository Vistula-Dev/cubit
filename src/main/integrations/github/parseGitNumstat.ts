import type { GitHubCommitFile } from '../../../shared/integrations/github/contracts.ts'

export function parseGitNumstat(output: string): GitHubCommitFile[] {
  const entries = output.split('\0')
  const files: GitHubCommitFile[] = []
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]
    if (!entry) continue
    const first = entry.indexOf('\t')
    const second = entry.indexOf('\t', first + 1)
    const counts = [entry.slice(0, first), entry.slice(first + 1, second)]
    if (first < 0 || second < 0 || counts.some((value) => !/^(?:[0-9]+|-)$/.test(value)))
      throw new Error('Invalid Git file statistics.')
    let path = entry.slice(second + 1)
    if (!path) {
      const previous = entries[++index]
      const current = entries[++index]
      if (!previous || !current) throw new Error('Invalid Git rename statistics.')
      path = `${previous} \u2192 ${current}`
    }
    files.push({
      path,
      added: counts[0] === '-' ? null : Number(counts[0]),
      removed: counts[1] === '-' ? null : Number(counts[1])
    })
  }
  return files
}
