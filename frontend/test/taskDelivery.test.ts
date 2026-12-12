import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { submittedTask, taskBroadcast } from '../src/utils/taskDelivery.ts'

const txid = 'ab'.repeat(32)

test('ask for immediate delivery and accept final single-action wallet receipts', () => {
  assert.equal(taskBroadcast.acceptDelayedBroadcast, false)
  assert.equal(submittedTask({ txid }), txid)
  assert.equal(submittedTask({ txid, sendWithResults: [] }), txid)
  assert.equal(submittedTask({ txid, sendWithResults: [{ txid, status: 'unproven' }] }), txid)
})

test('pending, failed and contradictory receipts never report success', () => {
  for (const status of ['sending', 'failed'] as const) {
    assert.equal(submittedTask({ txid, sendWithResults: [{ txid, status }] }), null)
  }
  assert.equal(submittedTask({ txid, sendWithResults: [{ txid: 'cd'.repeat(32), status: 'unproven' }] }), null)
  assert.equal(submittedTask({ txid, sendWithResults: [{ txid, status: 'unproven' }, { txid, status: 'failed' }] }), null)
})

test('unsigned review and missing transaction IDs cannot create a phantom task', () => {
  assert.equal(submittedTask({}), null)
  assert.equal(submittedTask({ txid: 'unknown' }), null)
  assert.equal(submittedTask({ txid, signableTransaction: { tx: [], reference: 'YQ==' } }), null)
})
