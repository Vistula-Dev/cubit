import { execFileSync } from 'node:child_process'
import { writeFile, readFile, mkdir, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Project } from '../src/shared/projects'
import { app, page, test, userData, closeApp, launchApp } from './support/app'
import { createAndOpenProject, openProjectCreation, openProjectSection } from './support/steps'

test('Project delivery is chosen explicitly and saved', async () => {
  await createAndOpenProject(process.cwd())
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Delivery and GitHub')
  const delivery = page.getByRole('radiogroup', { name: 'Delivery' })
  await expect(delivery).toContainText('Choose delivery')
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('')
  await delivery.getByRole('radio', { name: /Merge locally/ }).check()
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const state = await window.api.projects.request({ action: 'state' })
        return state.ok ? state.projects[0].delivery : null
      })
    )
    .toBe('local')
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('')
  await delivery.getByRole('radio', { name: /GitHub pull request/ }).check()
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const state = await window.api.projects.request({ action: 'state' })
        return state.ok ? state.projects[0].delivery : null
      })
    )
    .toBe('github')
})

test('project creator initializes an opt-in repository using the saved parent location and editable kebab name', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  await settings
    .getByRole('textbox', { name: 'Search settings' })
    .fill('Default repository location')
  const preference = settings.getByRole('textbox', {
    name: 'Default repository location',
    exact: true
  })
  await expect(preference).toHaveValue('~/CubitProjects')
  const parent = join(userData, 'new repositories')
  await preference.fill(parent)
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  await expect(settings.getByRole('button', { name: 'Save', exact: true })).not.toHaveAttribute(
    'data-loading'
  )
  await page.keyboard.press('Escape')
  await expect(settings).not.toBeVisible()

  await openProjectCreation()
  const dialog = page.getByRole('dialog', { name: 'New Project', exact: true })
  const optIn = dialog.getByRole('checkbox', { name: 'Create a new Git repository' })
  await expect(optIn).not.toBeChecked()
  await expect(
    dialog.getByRole('textbox', { name: 'Local repository folder', exact: true })
  ).toHaveValue('')
  await expect(dialog.getByRole('textbox', { name: 'Repository name', exact: true })).toHaveCount(0)
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Python calculator')
  await optIn.check()
  await expect(
    dialog.getByRole('textbox', { name: 'Repository location', exact: true })
  ).toHaveValue(parent)
  const name = dialog.getByRole('textbox', { name: 'Repository name', exact: true })
  await expect(name).toHaveValue('python-calculator')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Python tools')
  await expect(name).toHaveValue('python-tools')
  await name.fill('../escape')
  expect(await name.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(false)
  await name.fill('custom-tools')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('My Python tools')
  await expect(name).toHaveValue('custom-tools')
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'repository-creation.png')
  })
  await mkdir(join(parent, 'custom-tools'), { recursive: true })
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('already exists')
  const recover = dialog.getByRole('button', { name: 'Create the repository here', exact: true })
  await expect(recover).toBeVisible()
  // The offer belongs to the refused folder, not to another name.
  await name.fill('python-tools')
  await expect(recover).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  const destination = join(parent, 'python-tools')
  expect(await readdir(destination)).toEqual(['.git'])
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(state.ok && state.projects[0].name).toBe('My Python tools')
  expect(state.ok && state.projects[0].repositoryLocation).toBe(await realpath(destination))
})

test('a new repository opens its board and gets its first commit from there', async () => {
  const folder = join(userData, 'calculator')
  await mkdir(folder)
  await writeFile(join(folder, 'one.txt'), 'one')
  await writeFile(join(folder, 'two.txt'), 'two')
  await openProjectCreation()
  const creation = page.getByRole('dialog', { name: 'New Project', exact: true })
  await creation.getByRole('checkbox', { name: 'Create a new Git repository' }).check()
  await creation.getByRole('textbox', { name: 'Repository location', exact: true }).fill(userData)
  await creation.getByRole('textbox', { name: 'Repository name', exact: true }).fill('calculator')
  await creation.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(creation.getByRole('alert')).toContainText('2 files, which stay untouched')
  await creation.getByRole('button', { name: 'Create the repository here', exact: true }).click()
  await expect(creation).not.toBeVisible()

  const missing = page.getByText(
    'This repository has no commits yet. Agents need one to start from.',
    { exact: true }
  )
  await expect(missing).toBeVisible()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'repository-notice.png')
  })
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', windowsHide: true }).trim()
  git('symbolic-ref', 'HEAD', 'refs/heads/trunk')
  git('config', 'user.name', 'Cubit test')
  git('config', 'user.email', 'cubit@example.com')

  await page.getByRole('button', { name: 'Make first commit…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'First commit', exact: true })
  await expect(dialog).toContainText(await realpath(folder))
  await expect(dialog).toContainText('Branch: trunk')
  await expect(dialog.getByRole('listitem')).toHaveText(['one.txt', 'two.txt'])
  await expect(
    dialog.getByRole('checkbox', { name: 'Include these 2 files', exact: true })
  ).not.toBeChecked()
  await expect(dialog.getByRole('textbox', { name: 'Commit message' })).toHaveValue(
    'Initial commit'
  )
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'first-commit.png') })
  await dialog.getByRole('button', { name: 'Make first commit', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(missing).toHaveCount(0)
  expect(git('log', '--format=%s')).toBe('Initial commit')
  expect(git('status', '--porcelain').split(/\r?\n/)).toEqual(['?? one.txt', '?? two.txt'])
})

test('a commit made elsewhere while the dialog is open is kept as the only one', async () => {
  const folder = join(userData, 'clone')
  execFileSync('git', ['init', folder], { windowsHide: true })
  await createAndOpenProject(folder)
  await page.getByRole('button', { name: 'Make first commit…', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'First commit', exact: true })
  await expect(dialog.getByRole('textbox', { name: 'Commit message' })).toBeVisible()
  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-C', folder, '-c', 'user.name=Cubit', '-c', 'user.email=cubit@example.com', ...args],
      { encoding: 'utf8', windowsHide: true }
    ).trim()
  git('commit', '--allow-empty', '-m', 'From a terminal')
  await dialog.getByRole('button', { name: 'Make first commit', exact: true }).click()
  await expect(dialog).toContainText('This repository already has a commit. Nothing was changed.')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Make first commit…', exact: true })).toHaveCount(0)
  expect(git('log', '--format=%s')).toBe('From a terminal')
})

test('Project creation keeps an actionable repository failure open for correction', async () => {
  await openProjectCreation()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByRole('button', { name: 'Browse local repository folders' })
  ).toBeVisible()
  const repository = dialog.getByRole('textbox', { name: 'Local repository folder' })
  await repository.fill(join(userData, 'missing'))
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog.getByRole('alert')).toContainText('does not exist')

  await repository.fill(process.cwd())
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(
    page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
  ).toBeVisible()
})

test('project editor saves GitHub settings on blur, resets the target and disconnects beside the repository', async () => {
  await createAndOpenProject()
  await app!.evaluate(({ ipcMain }) => {
    let binding: {
      accountId: number
      repositoryId: number
      owner: string
      repository: string
      remote: string
      baseBranch: string
    } | null = null
    let rejectSave = true
    ipcMain.removeHandler('integrations:github')
    ipcMain.handle('integrations:github', (_event, request) => {
      if (request.action === 'project')
        return {
          ok: true,
          binding,
          remotes: [{ name: 'origin', owner: 'octocat', repository: 'repo' }]
        }
      if (request.action === 'repository')
        return {
          ok: true,
          defaultBranch: 'main',
          branches: ['main', 'release'],
          mergeOptions: { methods: ['squash'], autoMergeAllowed: false }
        }
      if (request.action === 'bind') {
        if (rejectSave) {
          rejectSave = false
          return { ok: false, error: 'Cannot save repository. Retry.' }
        }
        binding = {
          accountId: 1,
          repositoryId: 5,
          owner: 'octocat',
          repository: 'repo',
          remote: request.remote,
          baseBranch: request.baseBranch
        }
        return { ok: true, binding }
      }
      if (request.action === 'unbind') {
        binding = null
        return { ok: true }
      }
      return { ok: false, error: 'Unexpected account request' }
    })
  })
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Delivery and GitHub')
  await openProjectSection('Agent instructions')
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const github = details.getByRole('region', { name: 'Project GitHub connection', exact: true })
  const repository = github.getByRole('combobox', { name: 'Repository', exact: true })
  const target = github.getByRole('combobox', { name: 'Pull request target branch', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const saved = async (): Promise<string | null> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      const reply = await window.api.integrations.github.request({
        action: 'project',
        projectId: state.projects[0].id
      })
      return reply.ok ? (reply.binding?.baseBranch ?? null) : null
    })
  await expect(github.getByRole('button', { name: 'Save settings', exact: true })).toHaveCount(0)
  await expect(github.getByText('Account', { exact: true })).toHaveCount(0)
  await repository.click()
  await page.getByRole('option', { name: /octocat\/repo/ }).click()
  await expect(target).toHaveValue('main')
  await target.click()
  await page.getByRole('option', { name: 'release', exact: true }).click()
  expect(await saved()).toBeNull()
  await name.focus()
  await expect(github.getByRole('alert')).toHaveText('Cannot save repository. Retry.')
  await expect(target).toHaveValue('release')
  await target.focus()
  await name.focus()
  await expect.poll(saved).toBe('release')
  await github
    .getByRole('button', { name: 'Reset Pull request target branch to default', exact: true })
    .click()
  await name.focus()
  await expect.poll(saved).toBe('main')
  await expect(github.getByText('Repository default: main', { exact: true })).toBeVisible()
  await github.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'project-editor-github.png'),
    fullPage: true
  })
  await github.getByRole('button', { name: 'Disconnect repository', exact: true }).click()
  await expect.poll(saved).toBeNull()
  await expect(repository).toHaveValue('')
  await name.focus()
  await expect(
    github.getByRole('button', { name: 'Disconnect repository', exact: true })
  ).toBeDisabled()
  const instructions = details.getByRole('textbox', {
    name: 'Commit message instructions',
    exact: true
  })
  await instructions.fill('Use a short summary')
  await name.focus()
  await details
    .getByRole('button', { name: 'Reset Commit message instructions to default', exact: true })
    .click()
  await expect(instructions).toHaveValue('')
  await page.mouse.move(0, 0)
  await instructions.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('tooltip', { name: /Overrides the repository/ })).toContainText(
    'Leave empty to use the repository instructions'
  )
})

test('project editor opens a tab, autosaves fields and checks, and protects invalid drafts', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const name = details.getByRole('textbox', { name: 'Name', exact: true })
  const description = details.getByRole('textbox', { name: 'Description', exact: true })
  const persisted = async (): Promise<Project> =>
    page.evaluate(async () => {
      const reply = await window.api.projects.request({ action: 'state' })
      if (!reply.ok) throw new Error(reply.error)
      return reply.projects[0]
    })
  await expect(page.getByRole('tab', { name: 'Edit E2E project', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Edit Project' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Work item timeline' })).toHaveCount(0)
  await name.fill('  Updated project  ')
  await description.focus()
  await expect.poll(async () => (await persisted()).name).toBe('Updated project')
  await expect(name).toHaveValue('Updated project')
  await description.fill('Project description')
  await name.focus()
  await expect.poll(async () => (await persisted()).description).toContain('Project description')
  await openProjectSection('Agent instructions')
  await details.getByRole('button', { name: 'New check', exact: true }).click()
  const checkModal = page.getByRole('dialog', { name: 'New check', exact: true })
  await checkModal.getByRole('textbox', { name: 'Name', exact: true }).fill('  Typecheck  ')
  await checkModal
    .getByRole('textbox', { name: 'Command / script', exact: true })
    .fill('  pnpm typecheck  ')
  await checkModal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await persisted()).checks[0]?.name).toBe('Typecheck')
  await expect.poll(async () => (await persisted()).checks[0]?.script).toBe('pnpm typecheck')
  await details.getByRole('button', { name: 'Edit Typecheck', exact: true }).click()
  const checkEditor = page.getByRole('dialog', { name: 'Edit check', exact: true })
  await checkEditor.getByRole('textbox', { name: 'Name', exact: true }).fill('Unwanted edit')
  await checkEditor.getByRole('button', { name: 'Cancel', exact: true }).click()
  const discardCheck = page.getByRole('dialog', { name: 'Discard unsaved changes?', exact: true })
  await discardCheck.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(checkEditor.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Unwanted edit'
  )
  await checkEditor.getByRole('button', { name: 'Cancel', exact: true }).click()
  await discardCheck.getByRole('button', { name: 'Discard', exact: true }).click()
  expect((await persisted()).checks[0].name).toBe('Typecheck')
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'project-editor.png') })
  await name.fill('')
  await description.focus()
  await expect(name).toHaveAccessibleDescription('Enter a Project name.')
  await page.getByRole('button', { name: 'Close Edit Updated project', exact: true }).click()
  const unsaved = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
  await expect(unsaved.getByText('Updated project', { exact: true })).toBeVisible()
  await expect(unsaved).toContainText('Discarding restores the last saved name.')
  await unsaved.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(name).toHaveValue('')
  expect((await persisted()).name).toBe('Updated project')
  await name.fill('Updated project')
  await name.blur()
  await expect(details.getByRole('status', { name: 'Unsaved sections' })).toBeEmpty()
  await details.getByRole('button', { name: 'Delete Typecheck' }).click()
  await name.focus()
  await expect.poll(async () => (await persisted()).checks.length).toBe(0)
  await details.getByRole('button', { name: 'Delete Project', exact: true }).click()
  const deletion = page.getByRole('dialog', { name: 'Delete Project', exact: true })
  await expect(deletion).toContainText('all associated work items and runs')
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click()
  await details.getByRole('button', { name: 'Updated project', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Updated project', exact: true })).toBeVisible()
})

/** Reads the Project that the main process has saved. */
async function savedProject(): Promise<Project> {
  return page.evaluate(async () => {
    const reply = await window.api.projects.request({ action: 'state' })
    if (!reply.ok) throw new Error(reply.error)
    return reply.projects[0]
  })
}

/** Adds a check and closes its dialog. */
async function addCheck(name: string, script: string): Promise<void> {
  await page.getByRole('button', { name: 'New check', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New check', exact: true })
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
  await dialog.getByRole('textbox', { name: 'Command / script', exact: true }).fill(script)
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('a missing Project name is marked beside its section and does not block a check', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const general = details.getByRole('region', { name: 'General', exact: true })
  const name = general.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('')
  // The press saves the name. The reason must not move the card away before the click.
  const agent = details.getByRole('region', { name: 'Agent instructions', exact: true })
  await agent.locator('summary').hover()
  await page.mouse.down()
  await page.waitForTimeout(200)
  await page.mouse.up()
  await addCheck('  Typecheck  ', '  pnpm typecheck  ')
  await expect(details).toContainText('Enter a Project name.')

  await expect
    .poll(async () => (await savedProject()).checks)
    .toMatchObject([{ name: 'Typecheck', script: 'pnpm typecheck' }])
  expect((await savedProject()).name).toBe('E2E project')
  await expect(name).toHaveValue('')
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await expect(name).toHaveAccessibleDescription('Enter a Project name.')
  await expect(general.locator('summary')).toContainText('Not saved')
  await expect(general.getByRole('button', { name: 'Try again' })).toHaveCount(0)
  const unsaved = details.getByRole('status', { name: 'Unsaved sections', exact: true })
  await expect(unsaved.getByRole('button')).toHaveText(['General'])

  await openProjectSection('General')
  await expect(name).toBeHidden()
  await expect(general.locator('summary')).toContainText('Enter a Project name.')
  await unsaved.getByRole('button', { name: 'General', exact: true }).click()
  await expect(name).toBeVisible()

  await name.fill('Renamed')
  await name.blur()
  await expect(general.getByText('Saved', { exact: true })).toBeVisible()
  await expect(unsaved).toBeEmpty()
  expect((await savedProject()).name).toBe('Renamed')
})

/** Holds the answer to every edit of a Project until the returned function gives it. */
async function holdProjectEdits(): Promise<{
  answer: (error?: string) => Promise<void>
  requested: () => Promise<Array<Partial<Project>>>
}> {
  await app!.evaluate(({ ipcMain }) => {
    type Handler = (event: unknown, input: { action: string }) => Promise<unknown>
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, Handler>
    }
    const original = handlers.get('projects:request')!
    const held = { requests: [] as unknown[], answer: [] as Array<(error?: string) => void> }
    Object.assign(globalThis, { heldProjectEdits: held })
    ipcMain.removeHandler('projects:request')
    ipcMain.handle('projects:request', async (event, input) => {
      if (input.action !== 'edit') return original(event, input)
      held.requests.push(input)
      const error = await new Promise<string | undefined>((resolve) => held.answer.push(resolve))
      return error ? { ok: false, error } : original(event, input)
    })
  })
  type Held = { requests: Array<Partial<Project>>; answer: Array<(error?: string) => void> }
  return {
    answer: async (error) => {
      await expect
        .poll(() =>
          app!.evaluate(
            () =>
              (globalThis as unknown as { heldProjectEdits: Held }).heldProjectEdits.answer.length
          )
        )
        .toBeGreaterThan(0)
      await app!.evaluate((_electron, message) => {
        const { answer } = (globalThis as unknown as { heldProjectEdits: Held }).heldProjectEdits
        answer.shift()!(message)
      }, error)
    },
    requested: () =>
      app!.evaluate(
        () => (globalThis as unknown as { heldProjectEdits: Held }).heldProjectEdits.requests
      )
  }
}

test('edits typed while a save fails are kept, and Try again saves the newest text once', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Agent instructions')
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const agent = details.getByRole('region', { name: 'Agent instructions', exact: true })
  const instructions = agent.getByRole('textbox', { name: 'Commit message instructions' })
  const unsaved = details.getByRole('status', { name: 'Unsaved sections', exact: true })
  const retry = agent.getByRole('button', { name: 'Try again', exact: true })
  await expect(agent.getByText('Used from the next Review on')).toBeVisible()
  await expect(agent.getByText('Used the next time checks run')).toBeVisible()
  const effect = agent.getByText('Used for the next commit message')
  const edits = await holdProjectEdits()
  // A live region announces each node that is added to it.
  await unsaved.evaluate((region) => {
    Object.assign(window, { announced: [] })
    new MutationObserver((records) =>
      records.forEach(({ type, target, addedNodes }) => {
        const changed = type === 'characterData' ? [target] : [...addedNodes]
        ;(window as unknown as { announced: unknown[] }).announced.push(
          ...changed
            .filter((node) => !(node instanceof Element && node.ariaHidden === 'true'))
            .map((node) => node.textContent)
        )
      })
    ).observe(region, { childList: true, characterData: true, subtree: true })
  })
  const announced = (): Promise<unknown> =>
    page.evaluate(() => (window as unknown as { announced: unknown[] }).announced)

  await instructions.fill('First')
  await expect(effect).toBeHidden()
  await instructions.blur()
  await expect(agent).toContainText('Saving…')
  await instructions.fill('Second')
  await edits.answer('The disk is full.')
  await expect(agent).toContainText('The disk is full.')
  await instructions.pressSequentially(' and newest')
  await expect(instructions).toHaveValue('Second and newest')
  expect(await announced()).toEqual(['Commit message instructions not saved. The disk is full.'])

  // Collapsing takes the focus from the field, which saves as always.
  await openProjectSection('Agent instructions')
  await edits.answer('The disk is still full.')
  await expect(instructions).toBeHidden()
  await expect(agent.locator('summary')).toContainText('Not saved')
  await expect(agent.locator('summary')).toContainText(
    'Commit message instructions: The disk is still full.'
  )
  await unsaved.getByRole('button', { name: 'Commit message instructions' }).click()
  await expect(instructions).toBeVisible()

  const before = (await edits.requested()).length
  await instructions.fill('Newest')
  await retry.click()
  await edits.answer()
  await expect(effect).toBeVisible()
  await instructions.blur()
  await expect(unsaved).toBeEmpty()
  expect((await edits.requested()).slice(before)).toMatchObject([{ commitInstructions: 'Newest' }])
  expect((await savedProject()).commitInstructions).toBe('Newest')

  // An older success must not call the later text saved.
  await instructions.fill('Older')
  await instructions.blur()
  await expect(agent).toContainText('Saving…')
  await instructions.fill('Later')
  await edits.answer()
  await expect.poll(async () => (await savedProject()).commitInstructions).toBe('Older')
  await expect(agent).not.toContainText('Saving…')
  await expect(effect).toBeHidden()
  await expect(instructions).toHaveValue('Later')
  await instructions.blur()
  await edits.answer()
  await expect(effect).toBeVisible()
  expect((await savedProject()).commitInstructions).toBe('Later')
})

test('Try again inside the title of a card saves without folding the card', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const details = page.getByRole('region', { name: 'Project details', exact: true })
  const general = details.getByRole('region', { name: 'General', exact: true })
  const name = general.getByRole('textbox', { name: 'Name', exact: true })
  const retry = general.getByRole('button', { name: 'Try again', exact: true })
  const edits = await holdProjectEdits()
  await name.fill('Renamed')
  await name.blur()
  await edits.answer('The disk is full.')
  for (const key of ['Enter', 'Space']) {
    await retry.press(key)
    await edits.answer('The disk is full.')
    await expect(retry).toBeVisible()
    await expect(name).toBeVisible()
  }
  await retry.click()
  await edits.answer()
  await expect(general.getByText('Saved', { exact: true })).toBeVisible()
  await expect(name).toBeVisible()
  expect(await edits.requested()).toHaveLength(4)
  expect((await savedProject()).name).toBe('Renamed')
})

test('import starts unselected and recognizes both projects on reopening', async () => {
  await closeApp()
  const settings = join(userData, 'settings.json')
  const config = JSON.parse(await readFile(settings, 'utf8'))
  config.providers.codex.home = userData
  config.providers.claude = { ...config.providers.codex, enabled: false }
  await writeFile(settings, JSON.stringify(config))
  const sessions = join(userData, 'sessions')
  await mkdir(sessions, { recursive: true })
  for (const id of ['north', 'south']) {
    const cwd = join(userData, id)
    execFileSync('git', ['init', cwd])
    await writeFile(
      join(sessions, id + '.jsonl'),
      JSON.stringify({
        type: 'session_meta',
        payload: { id, cwd, timestamp: new Date().toISOString() }
      })
    )
  }
  await launchApp()
  await page.getByRole('button', { name: 'Import projects', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Import projects' })
  const submit = dialog.getByRole('button', { name: 'Import', exact: true })
  await expect(submit).toBeDisabled()
  for (const id of ['north', 'south']) await dialog.getByRole('checkbox', { name: id }).check()
  await submit.click()
  await expect(dialog).toBeHidden()
  await openProjectCreation()
  await page.getByRole('dialog', { name: 'New Project' }).getByText('Import projects').click()
  await expect(dialog.getByText('Already in Cubit')).toHaveCount(2)
})

test('the Project summary model saves independently of a draft and can follow Settings again', async () => {
  await createAndOpenProject(process.cwd())
  const setGeneralModel = async (modelId: string): Promise<void> => {
    const reply = await page.evaluate(
      (modelId) =>
        window.api.settings.request({
          action: 'patch',
          patch: { 'git.pullRequestSummaryTarget': { providerId: 'codex', modelId, effort: null } }
        }),
      modelId
    )
    expect(reply.ok).toBe(true)
  }
  await setGeneralModel('text-model')
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Delivery and GitHub')
  const section = page.getByRole('region', { name: 'Delivery and GitHub' })
  const model = section.getByRole('combobox', { name: 'Model Target' })
  await expect(section.getByText('Same as in Settings')).toBeVisible()
  await expect(model).toContainText('Text Only')
  await model.click()
  await page.getByRole('option', { name: /Text Only/ }).click()
  await expect(section.getByText('Only for E2E project')).toBeVisible()
  await setGeneralModel('fake-model')
  await expect(model).toContainText('Text Only')
  await page.setViewportSize({ width: 1280, height: 940 })
  await section.evaluate((el) => el.scrollIntoView())
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/override-after.png') })
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('')
  await section.getByRole('button', { name: 'Use the review or implementation model' }).click()
  await expect(model).toContainText('Select a model target')
  await expect(section.getByText('Only for E2E project')).toBeVisible()
  await section.getByRole('button', { name: 'Use the value from Settings' }).click()
  await expect(section.getByText('Same as in Settings')).toBeVisible()
  await expect(model).toContainText('Fake Model')
  await setGeneralModel('text-model')
  await expect(model).toContainText('Text Only')
  await expect(name).toHaveValue('')
})
