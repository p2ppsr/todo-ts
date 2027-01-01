import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LockingScript, Transaction, UnlockingScript } from '@bsv/sdk'
import { parseTaskCache, serializeTaskCache } from '../src/utils/taskCache.ts'

const transaction = new Transaction(1, [{ sourceTXID: '00'.repeat(32), sourceOutputIndex: 0xffffffff, unlockingScript: UnlockingScript.fromASM('OP_1'), sequence: 0xffffffff }], [{ satoshis: 1, lockingScript: LockingScript.fromASM('OP_TRUE') }], 0)
const task = { task: 'Return the book', savedAt: 1, sats: 1, outpoint: transaction.id('hex') + '.0', lockingScript: '51', beef: new Uint8Array(transaction.toAtomicBEEF()) }

test('SDK4 typed BEEF survives JSON cold-cache storage as canonical bytes', () => {
  const raw = serializeTaskCache({ [task.task]: task })
  assert.deepEqual(JSON.parse(raw)[task.task].beef, Array.from(task.beef))
  assert.deepEqual(parseTaskCache(raw)[task.task].beef, Array.from(task.beef))
  const legacy = { ...task, beef: Array.from(task.beef) }
  assert.deepEqual(parseTaskCache(JSON.stringify({ [task.task]: legacy }))[task.task], legacy)
})

test('invalid or ambiguous cache entries cannot be submitted as task BEEF', () => {
  for (const beef of [{ 0: 1, 1: 2 }, [256], [-1], [1.5], [], [1, 2, 3], [...task.beef, 0], null]) {
    assert.deepEqual(parseTaskCache(JSON.stringify({ [task.task]: { ...task, beef } })), {})
  }
  for (const mismatch of [{ outpoint: 'ab'.repeat(32) + '.0' }, { outpoint: transaction.id('hex') + '.1' }, { sats: 2 }, { lockingScript: '52' }]) {
    assert.deepEqual(parseTaskCache(JSON.stringify({ [task.task]: { ...task, beef: Array.from(task.beef), ...mismatch } })), {})
  }
  assert.deepEqual(parseTaskCache(JSON.stringify({ another: { ...task, beef: Array.from(task.beef) } })), {})
})
