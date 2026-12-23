import { parseGitNumstat } from '../../../../src/main/integrations/github/parseGitNumstat.ts'

test('commit statistics preserve spaces, tabs, newlines, renames, deletions and binary files', () => {
  expect(
    parseGitNumstat(
      '12\t3\tsrc/file name.ts\0' +
        '0\t8\tdeleted.txt\0' +
        '-\t-\timage.png\0' +
        '1\t2\t\0old\tname\0new\nname\0'
    )
  ).toEqual([
    { path: 'src/file name.ts', added: 12, removed: 3 },
    { path: 'deleted.txt', added: 0, removed: 8 },
    { path: 'image.png', added: null, removed: null },
    { path: 'old\tname \u2192 new\nname', added: 1, removed: 2 }
  ])
  expect(parseGitNumstat('')).toEqual([])
})

test.each(['bad\t2\tfile\0', '1\t2\t\0missing-new-name\0'])(
  'invalid commit statistics are rejected',
  (output) => {
    expect(() => parseGitNumstat(output)).toThrow('Invalid Git')
  }
)
