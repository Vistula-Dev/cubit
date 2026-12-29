import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ensureReachableBounds,
  isWindowReachable,
  type WindowRect
} from '../../../src/main/windows/reachableBounds.ts'

const primary: WindowRect = { x: 0, y: 0, width: 1920, height: 1040 }

test('keeps a window untouched when its title bar and controls can be reached', () => {
  const normal: WindowRect = { x: 100, y: 80, width: 900, height: 670 }
  assert.equal(isWindowReachable(normal, [primary], 'win32'), true)
  assert.equal(isWindowReachable(normal, [primary], 'darwin'), true)
  assert.deepEqual(ensureReachableBounds(normal, [primary], { platform: 'win32' }), normal)

  // Bottom of the window extends below the screen, but the title bar and controls remain on screen.
  const lowWindow: WindowRect = { x: 100, y: 700, width: 900, height: 670 }
  assert.equal(isWindowReachable(lowWindow, [primary], 'win32'), true)
  assert.deepEqual(ensureReachableBounds(lowWindow, [primary], { platform: 'win32' }), lowWindow)

  // Slightly off the left edge on Windows still leaves controls and draggable title bar reachable.
  const leftOverlap: WindowRect = { x: -120, y: 100, width: 900, height: 670 }
  assert.equal(isWindowReachable(leftOverlap, [primary], 'win32'), true)
  assert.deepEqual(
    ensureReachableBounds(leftOverlap, [primary], { platform: 'win32' }),
    leftOverlap
  )

  // Windows snap bounds include an invisible ~7px resize border on the outer edge.
  const rightSnapped: WindowRect = { x: 953, y: 0, width: 974, height: 1040 }
  assert.equal(isWindowReachable(rightSnapped, [primary], 'win32'), true)
  assert.deepEqual(
    ensureReachableBounds(rightSnapped, [primary], { platform: 'win32' }),
    rightSnapped
  )
})

test('moves a window whose title bar is above the screen', () => {
  const partiallyAbove: WindowRect = { x: 200, y: -20, width: 900, height: 670 }
  const completelyAbove: WindowRect = { x: 200, y: -500, width: 900, height: 670 }
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    assert.equal(isWindowReachable(partiallyAbove, [primary], platform), false)
    assert.deepEqual(ensureReachableBounds(partiallyAbove, [primary], { platform }), {
      x: 200,
      y: 0,
      width: 900,
      height: 670
    })
    assert.equal(isWindowReachable(completelyAbove, [primary], platform), false)
    assert.deepEqual(ensureReachableBounds(completelyAbove, [primary], { platform }), {
      x: 200,
      y: 0,
      width: 900,
      height: 670
    })
  }
})

test('moves a window saved 20 px inside the right or left edge so its controls can be reached', () => {
  const twentyPxInsideRight: WindowRect = { x: 1900, y: 100, width: 900, height: 670 }
  const twentyPxInsideLeft: WindowRect = { x: -880, y: 100, width: 900, height: 670 }
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    assert.equal(isWindowReachable(twentyPxInsideRight, [primary], platform), false)
    const movedFromRight = ensureReachableBounds(twentyPxInsideRight, [primary], { platform })
    assert.deepEqual(movedFromRight, { x: 1020, y: 100, width: 900, height: 670 })
    assert.equal(isWindowReachable(movedFromRight!, [primary], platform), true)

    assert.equal(isWindowReachable(twentyPxInsideLeft, [primary], platform), false)
    const movedFromLeft = ensureReachableBounds(twentyPxInsideLeft, [primary], { platform })
    assert.deepEqual(movedFromLeft, { x: 0, y: 100, width: 900, height: 670 })
    assert.equal(isWindowReachable(movedFromLeft!, [primary], platform), true)
  }
})

test('moves a window whose title bar sits between two screens or in a stepped dead zone', () => {
  // Gap between two horizontal monitors: 50 px touches each screen, middle is empty.
  const leftScreen: WindowRect = { x: 0, y: 0, width: 1000, height: 800 }
  const rightScreen: WindowRect = { x: 1400, y: 0, width: 1000, height: 800 }
  const betweenGap: WindowRect = { x: 960, y: 100, width: 480, height: 400 }
  for (const platform of ['win32', 'darwin'] as const) {
    assert.equal(isWindowReachable(betweenGap, [leftScreen, rightScreen], platform), false)
    const rescued = ensureReachableBounds(betweenGap, [leftScreen, rightScreen], { platform })
    assert.ok(rescued)
    assert.equal(isWindowReachable(rescued, [leftScreen, rightScreen], platform), true)
  }

  // Stepped monitors: body touches the lower right screen, but the title bar sits in the void above it.
  const highLeft: WindowRect = { x: 0, y: 0, width: 1920, height: 1080 }
  const lowRight: WindowRect = { x: 1920, y: 400, width: 1920, height: 680 }
  const titleBarInDeadZone: WindowRect = { x: 2000, y: 100, width: 900, height: 670 }
  for (const platform of ['win32', 'darwin'] as const) {
    assert.equal(isWindowReachable(titleBarInDeadZone, [highLeft, lowRight], platform), false)
    assert.deepEqual(
      ensureReachableBounds(titleBarInDeadZone, [highLeft, lowRight], { platform }),
      {
        x: 2000,
        y: 400,
        width: 900,
        height: 670
      }
    )
  }

  // Two flush monitors with the same top edge allow a window straddling the seam.
  const flushRight: WindowRect = { x: 1920, y: 0, width: 1920, height: 1040 }
  const acrossSeam: WindowRect = { x: 1500, y: 100, width: 900, height: 670 }
  assert.equal(isWindowReachable(acrossSeam, [primary, flushRight], 'win32'), true)
  assert.equal(isWindowReachable(acrossSeam, [primary, flushRight], 'darwin'), true)
})

test('shrinks and moves an unreachable window that is larger than the target screen', () => {
  const laptop: WindowRect = { x: 0, y: 0, width: 1280, height: 720 }
  const hugeOffscreen: WindowRect = { x: 2000, y: 100, width: 1800, height: 1100 }
  for (const platform of ['win32', 'darwin'] as const) {
    assert.equal(isWindowReachable(hugeOffscreen, [laptop], platform), false)
    assert.deepEqual(ensureReachableBounds(hugeOffscreen, [laptop], { platform }), {
      x: 0,
      y: 0,
      width: 1280,
      height: 720
    })
  }

  // On Windows/Linux, a huge window anchored at (0, 0) has its controls off-screen.
  const hugeAtOrigin: WindowRect = { x: 0, y: 0, width: 1600, height: 1000 }
  assert.equal(isWindowReachable(hugeAtOrigin, [laptop], 'win32'), false)
  assert.deepEqual(ensureReachableBounds(hugeAtOrigin, [laptop], { platform: 'win32' }), {
    x: 0,
    y: 0,
    width: 1280,
    height: 720
  })
})

test('moves an unreachable window onto the preferred screen when one is specified', () => {
  const secondScreen: WindowRect = { x: 1920, y: 0, width: 1920, height: 1040 }
  const lost: WindowRect = { x: -2000, y: 100, width: 900, height: 670 }
  const moved = ensureReachableBounds(lost, [primary, secondScreen], {
    preferredWorkArea: secondScreen,
    platform: 'win32'
  })
  assert.deepEqual(moved, { x: 1920, y: 100, width: 900, height: 670 })
})

test('returns undefined when no screens are available', () => {
  const bounds: WindowRect = { x: 100, y: 100, width: 900, height: 670 }
  assert.equal(isWindowReachable(bounds, []), false)
  assert.equal(ensureReachableBounds(bounds, []), undefined)
})
