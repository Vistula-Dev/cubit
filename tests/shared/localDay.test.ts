import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import { dayBefore, localDay } from '../../src/shared/localDay.ts'

const timeZone = process.env.TZ
afterEach(() => {
  if (timeZone === undefined) delete process.env.TZ
  else process.env.TZ = timeZone
})

test('a moment belongs to the calendar day of the current time zone', () => {
  const moment = new Date('2026-06-10T23:30:00.000Z')
  process.env.TZ = 'UTC'
  assert.equal(localDay(moment), '2026-06-10')
  process.env.TZ = 'Europe/Warsaw'
  assert.equal(localDay(moment), '2026-06-11')
  process.env.TZ = 'America/New_York'
  assert.equal(localDay(moment), '2026-06-10')
})

test('the day before crosses months, years and leap days', () => {
  assert.equal(dayBefore('2026-07-01'), '2026-06-30')
  assert.equal(dayBefore('2027-01-01'), '2026-12-31')
  assert.equal(dayBefore('2028-03-01'), '2028-02-29')
})

test('the day before is right around days with 23 or 25 hours or without a midnight', () => {
  process.env.TZ = 'Europe/Warsaw'
  assert.equal(dayBefore('2026-03-30'), '2026-03-29')
  assert.equal(dayBefore('2026-10-26'), '2026-10-25')
  process.env.TZ = 'America/Sao_Paulo'
  assert.equal(dayBefore('2018-11-05'), '2018-11-04')
  assert.equal(dayBefore('2018-11-04'), '2018-11-03')
})
