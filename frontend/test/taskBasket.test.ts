import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Beef } from '@bsv/sdk'
import { readTaskBasketTransactions } from '../src/utils/taskBasket.ts'

test('a never-created basket opens the empty task list', () => {
  assert.equal(readTaskBasketTransactions({ totalOutputs: 0, outputs: [] }), null)
})

test('a nonempty basket still requires the transactions needed to redeem its tasks', () => {
  const result = {
    totalOutputs: 1,
    outputs: [{ outpoint: 'example.0', satoshis: 1 }]
  }
  assert.throws(() => readTaskBasketTransactions(result), /did not return transaction data/)
  const beef = new Beef().toBinary()
  assert.ok(readTaskBasketTransactions({ ...result, BEEF: beef }) instanceof Beef)
})
