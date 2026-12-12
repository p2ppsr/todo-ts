import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { taskWalletLabels } from '../src/utils/taskWalletLabels.ts'

test('wallet details distinguish putting funds aside from releasing them', () => {
  assert.match(taskWalletLabels.save.detail, /^Save task.*set aside deposit$/)
  assert.match(taskWalletLabels.complete.detail, /^Complete task.*release deposit$/)
  for (const { action, detail } of Object.values(taskWalletLabels)) {
    assert.ok(action.length <= 128 && detail.length <= 40)
    assert.doesNotMatch(detail, /refund|free|\d/i)
  }
})
