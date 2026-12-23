import { EventEmitter } from 'node:events'
import type { AppUpdateState } from '../../../src/shared/appUpdates.ts'

const autoUpdater = Object.assign(new EventEmitter(), {
  autoDownload: false,
  autoInstallOnAppQuit: false,
  checkForUpdates: jest.fn(),
  quitAndInstall: jest.fn()
})
const app = { isPackaged: true, getVersion: () => '1.0.0' }

jest.mock('electron', () => ({ app }))
jest.mock('electron-updater', () => ({ autoUpdater }))

async function startUpdater(): Promise<{
  updater: import('../../../src/main/updates/AppUpdater.ts').AppUpdater
  published: AppUpdateState[]
}> {
  const { AppUpdater } = await import('../../../src/main/updates/AppUpdater.ts')
  const published: AppUpdateState[] = []
  const updater = new AppUpdater((state) => published.push(state))
  updater.start()
  return { updater, published }
}

beforeEach(() => {
  jest.useFakeTimers()
  autoUpdater.removeAllListeners()
  autoUpdater.checkForUpdates.mockReset().mockResolvedValue(null)
  autoUpdater.quitAndInstall.mockReset()
  app.isPackaged = true
})
afterEach(() => jest.useRealTimers())

test('an unpackaged build never checks for updates', async () => {
  app.isPackaged = false
  const { updater, published } = await startUpdater()
  await updater.check()
  expect(updater.snapshot.status).toBe('disabled')
  expect(published).toEqual([])
  expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled()
})

test('a found update is downloaded, published and offered for installation', async () => {
  const { updater, published } = await startUpdater()
  expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
  autoUpdater.emit('checking-for-update')
  autoUpdater.emit('update-available', { version: '1.1.0' })
  autoUpdater.emit('download-progress', { percent: 104 })
  await updater.check()
  expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
  expect(updater.downloaded).toBe(false)
  autoUpdater.emit('update-downloaded', { version: '1.1.0' })
  expect(updater.downloaded).toBe(true)
  expect(published.map(({ status, version, percent }) => [status, version, percent])).toEqual([
    ['idle', null, null],
    ['checking', null, null],
    ['downloading', '1.1.0', 0],
    ['downloading', '1.1.0', 100],
    ['downloaded', '1.1.0', 100]
  ])
  updater.install()
  expect(autoUpdater.quitAndInstall).toHaveBeenCalledWith(true, true)
})

test('a failed check is reported and the next one runs on schedule', async () => {
  const { updater } = await startUpdater()
  autoUpdater.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
  await updater.check()
  autoUpdater.emit('error', new Error('x'.repeat(400)))
  expect(updater.snapshot).toMatchObject({
    status: 'error',
    message: 'Could not update Cubit. Check your internet connection and try again.'
  })
  await jest.advanceTimersByTimeAsync(4 * 60 * 60 * 1000)
  expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(3)
  autoUpdater.emit('checking-for-update')
  expect(updater.snapshot).toMatchObject({ status: 'checking', message: null })
})
