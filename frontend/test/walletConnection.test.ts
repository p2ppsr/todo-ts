import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { connectTodoWallet } from '../src/utils/walletConnection.ts'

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
