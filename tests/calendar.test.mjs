import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import { monthGrid, moveMonth, tokyoToday } from '../src/calendar.ts'
import { openDatabase } from '../src/database.ts'

test('Tokyo rolls over at 15:00 UTC', () => {
  assert.equal(tokyoToday(new Date('2026-12-03T14:59:59Z')), '2026-12-03')
  assert.equal(tokyoToday(new Date('2026-12-03T15:00:00Z')), '2026-12-04')
})
test('moves across December and January in both directions', () => {
  assert.equal(moveMonth('2026-12', 1), '2027-01')
  assert.equal(moveMonth('2027-01', -1), '2026-12')
})
test('leap February starts on Monday and fills six weeks', () => {
  const dates = monthGrid('2024-02')
  assert.equal(dates.length, 42)
  assert.equal(dates[0], '2024-01-29')
  assert.equal(dates[31], '2024-02-29')
  assert.equal(dates[41], '2024-03-10')
})
test('creates the IndexedDB schema and reopens it', async () => {
  const first = await openDatabase()
  assert.equal(first.version, 2)
  assert.ok(first.objectStoreNames.contains('preferences'))
  assert.ok(first.objectStoreNames.contains('entries'))
  first.close()
  const reopened = await openDatabase()
  assert.ok(reopened.objectStoreNames.contains('preferences'))
  reopened.close()
})
