import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultRepositoryName, repositoryNameSchema } from '../../src/shared/repositoryCreation.ts'

test('repository names default to kebab case, preserving letters and numbers', () => {
  for (const [name, expected] of [
    ['Python calculator', 'python-calculator'],
    ['  MyProject 2.0! ', 'my-project-2-0'],
    ['Café tools', 'cafe-tools'],
    ['中文项目', '中文项目'],
    ['', ''],
    ['!!!', '']
  ])
    assert.equal(defaultRepositoryName(name), expected)
})

test('repository folder names reject traversal and names invalid on Windows or Unix', () => {
  for (const name of [
    '',
    '.',
    '..',
    '../escape',
    'folder/sub',
    'folder\\sub',
    'C:drive',
    'bad\0name',
    'bad\nname',
    'trailing.',
    'trailing ',
    'CON',
    'nul.txt',
    'COM1',
    'Lpt9.log',
    'x'.repeat(256)
  ]) {
    assert.equal(repositoryNameSchema.safeParse(name).success, false, name)
  }
  for (const name of ['python-calculator', 'My project', '项目', 'console', 'null', '-tools']) {
    assert.equal(repositoryNameSchema.safeParse(name).success, true, name)
  }
})
