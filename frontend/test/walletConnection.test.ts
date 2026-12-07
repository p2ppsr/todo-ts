import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { connectTodoWallet, readRestoringWallet, taskReadIssue } from '../src/utils/walletConnection.ts'

test('an embedded page uses the installed native wallet without racing probes', async () => {
  let discoveryProbes = 0
  const page = {
    ReactNativeWebView: { postMessage: () => {} },
    CWI: {
      getVersion: async () => {
        discoveryProbes += 1
        throw new Error('Native bridge is slower than automatic discovery')
      },
      getNetwork: async () => ({ network: 'testnet' })
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: page })
  try {
    const { wallet, embedded } = connectTodoWallet(page as unknown as Window)
    assert.equal(embedded, true)
    assert.deepEqual(await wallet.getNetwork({}), { network: 'testnet' })
    assert.equal(discoveryProbes, 0)
    assert.equal(connectTodoWallet({} as Window).embedded, false)
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('an inventory read waits for the original wallet to finish opening', async () => {
  const waits: number[] = []
  let requests = 0
  const entries = await readRestoringWallet(async () => {
    if (++requests < 3) throw new Error('Wallet profile is changing. Wait for it to finish before trying again.')
    return ['existing task']
  }, async delay => { waits.push(delay) })
  assert.deepEqual(entries, ['existing task'])
  assert.equal(requests, 3)
  assert.deepEqual(waits, [1500, 3000])
  await assert.rejects(readRestoringWallet(async () => { throw new Error('Permission denied') }, async () => {
    assert.fail('a rejected permission must never be retried')
  }), /Permission denied/)
})

test('task read feedback distinguishes wallet denial from failed or incomplete reads', () => {
  assert.equal(taskReadIssue(Object.assign(new Error('Wallet request denied'), { permissionDenied: true })), 'access-denied')
  assert.equal(taskReadIssue(Object.assign(new Error('Wallet request denied'), { code: 'ERR_PERMISSION_DENIED' })), 'access-denied')
  assert.equal(taskReadIssue(new Error('Permission denied')), 'unavailable')
  assert.equal(taskReadIssue(new Error('This app is paused on this device. Resume it in Manage App to continue.')), 'paused')
  assert.equal(taskReadIssue(new Error('Wallet access is paused for this site. Open Apps & Permissions to resume.')), 'paused')
  assert.equal(taskReadIssue(Object.assign(new Error('Missing response'), { permissionDenied: false })), 'unavailable')
})
