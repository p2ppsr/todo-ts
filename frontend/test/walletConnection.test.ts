import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readTaskRows, connectTodoWallet, readRestoringWallet, taskReadIssue, taskRequestRefusal } from '../src/utils/walletConnection.ts'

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

test('a typed denial can reassure the user only while awaiting a wallet decision', () => {
  const denied = Object.assign(new Error('Permission denied.'), { permissionDenied: true, code: 1 })
  const code = Object.assign(new Error('User declined'), { code: 'ERR_PERMISSION_DENIED' })
  for (const error of [denied, code]) {
    assert.equal(taskRequestRefusal(error, 'draft'), 'denied')
    assert.equal(taskRequestRefusal(error, 'review'), 'denied')
    assert.equal(taskRequestRefusal(error, 'signing'), null)
    assert.equal(taskRequestRefusal(error, 'returned'), null)
  }
})

test('unknown or contradictory wallet outcomes are never described as a cancellation', () => {
  for (const error of [
    new Error('Permission denied.'),
    new Error('Lost connection'),
    Object.assign(new Error('Declined'), { code: 1 }),
    { permissionDenied: true },
    ...['txid', 'tx', 'sendWithResults', 'signableTransaction', 'reference'].map(key =>
      Object.assign(new Error('Request denied'), { permissionDenied: true, [key]: 'ambiguous' }))
  ]) assert.equal(taskRequestRefusal(error, 'review'), null)
})

test('slow startup can finish after the first ten seconds without losing the original list', async () => {
  const waits: number[] = []
  const tasks = await readRestoringWallet(async () => {
    if (waits.length < 4) throw new Error('Wallet profile is changing. Wait for it to finish before trying again.')
    return ['existing task']
  }, async ms => { waits.push(ms) })
  assert.deepEqual(tasks, ['existing task'])
  assert.ok(waits.reduce((sum, ms) => sum + ms, 0) > 10000)
})

test('a wallet that is still opening gets a bounded wait and its own read issue', async () => {
  const opening = new Error('Wallet is not ready yet.')
  let delay = 0
  let attempts = 0
  await assert.rejects(readRestoringWallet(async () => {
    attempts++
    throw opening
  }, async ms => { delay += ms }), opening)
  assert.equal(taskReadIssue(opening), 'opening')
  assert.ok(delay >= 15000 && delay <= 30000)
  assert.ok(attempts <= 8)
})

test('denial takes precedence over retryable wording, connectivity and other errors are not retried', async () => {
  for (const error of [
    Object.assign(new Error('Wallet is not ready yet.'), { permissionDenied: true }),
    Object.assign(new Error('Wallet profile is changing.'), { code: 'ERR_PERMISSION_DENIED' }),
    new Error('Wallet access is paused for this site.'),
    new Error('Network request failed'),
    new Error('Wallet request canceled because the app backgrounded.')
  ]) {
    await assert.rejects(readRestoringWallet(async () => { throw error }, async () => {
      assert.fail('only a wallet opening notice can be retried')
    }), error)
  }
})

test('interrupted task loading stays read-only until the user explicitly asks again', async () => {
  const interrupted = Object.assign(new Error('Request stopped'), { code: 1, walletInterrupted: true })
  let reads = 0
  await assert.rejects(readRestoringWallet(async () => {
    reads++
    throw interrupted
  }, async () => assert.fail('interrupted reads must not restart on their own')), err => err === interrupted)
  assert.equal(reads, 1)
  assert.equal(taskReadIssue(interrupted), 'interrupted')
  assert.equal(taskReadIssue(Object.assign(new Error('Request stopped'), { code: 1 })), 'unavailable')
  assert.equal(taskReadIssue(Object.assign(new Error('Request stopped'), { walletInterrupted: 'true' })), 'unavailable')
  assert.equal(taskRequestRefusal(interrupted, 'review'), null)
  assert.equal(taskRequestRefusal(interrupted, 'signing'), null)
  assert.equal(taskRequestRefusal(interrupted, 'returned'), null)
})

test('only retry a read that the opening mobile wallet has not dispatched', async () => {
  const opening = new Error('Your wallet is opening or changing profiles. Wait for it to finish, then try again.')
  let reads = 0
  const waits: number[] = []
  assert.equal(await readRestoringWallet(async () => {
    if (++reads === 1) throw opening
    return 'loaded'
  }, async ms => { waits.push(ms) }), 'loaded')
  assert.deepEqual(waits, [1500])
  assert.equal(reads, 2)
  assert.equal(taskReadIssue(Object.assign(new Error(opening.message), { walletInterrupted: true })), 'interrupted')
  assert.equal(taskReadIssue(Object.assign(new Error(opening.message), { permissionDenied: true })), 'access-denied')
  assert.equal(taskReadIssue(new Error('Wallet profile changed while this call completed. Check the original operation before retrying.')), 'unavailable')
  assert.equal(taskRequestRefusal(opening, 'signing'), null)
})

test('the four-output case keeps readable tasks in order without retrying decryption', async () => {
  const visited: number[] = []
  const result = await readTaskRows([1, 2, 3, 4], async n => {
    visited.push(n)
    if (n % 2 === 0) throw new Error('Decryption failed!')
    return n
  })
  assert.deepEqual(result, { readable: [1, 3], unreadable: 2 })
  assert.deepEqual(visited, [1, 2, 3, 4])
  assert.deepEqual(await readTaskRows([1], async () => { throw new Error('Decryption failed!') }),
    { readable: [], unreadable: 1 })
  assert.deepEqual(await readTaskRows([1], async n => n), { readable: [1], unreadable: 0 })
})

test('an interrupted or denied read cannot reveal partial results from another profile', async () => {
  for (const e of [new Error('Profile changed'), new Error('Invalid task outpoint'),
    Object.assign(new Error('Decryption failed!'), { permissionDenied: true }),
    Object.assign(new Error('Decryption failed!'), { walletInterrupted: true })]) {
    await assert.rejects(readTaskRows([1, 2], async n => {
      if (n === 2) throw e
      return n
    }), error => error === e)
  }
})

test('a signed-out wallet settles immediately without automatic opening retries', async () => {
  const errors = [
    new Error('Sign in to your wallet to continue.'),
    Object.assign(new Error('Wallet is not ready yet.'), { errorCode: 'WALLET_NOT_AUTHENTICATED' }),
    Object.assign(new Error('Sign-in required'), { code: 'WALLET_NOT_AUTHENTICATED' })
  ]
  for (const error of errors) {
    let reads = 0
    await assert.rejects(readRestoringWallet(async () => {
      reads++
      throw error
    }, async () => assert.fail('signed-out reads must not retry automatically')), candidate => candidate === error)
    assert.equal(reads, 1)
    assert.equal(taskReadIssue(error), 'signed-out')
    for (const phase of ['draft', 'review', 'signing', 'returned'] as const) assert.equal(taskRequestRefusal(error, phase), null)
    await assert.rejects(readTaskRows([1, 2], async n => { if (n === 2) throw error; return n }), candidate => candidate === error)
  }
  assert.equal(taskReadIssue(Object.assign(new Error(errors[0].message), { walletInterrupted: true })), 'interrupted')
  assert.equal(taskReadIssue(Object.assign(new Error(errors[0].message), { permissionDenied: true })), 'access-denied')
  assert.equal(taskReadIssue(Object.assign(new Error('Request stopped'), { code: 1 })), 'unavailable')
})

test('a denial cannot override a conflicting result, an interruption, or an unknown error code', () => {
  for (const conflict of [
    { code: 5, reviewActionResults: [] }, { code: 7 }, { code: 1, errorCode: 'WALLET_SESSION_INVALID' },
    { walletInterrupted: true }, { result: { txid: 'ambiguous' } }, { cause: new Error('Disconnected') },
    { code: 'ERR_PERMISSION_DENIED', permissionDenied: false }, { code: 'ERR_PERMISSION_DENIED', noSendChange: [] },
    { code: 'ERR_PERMISSION_DENIED', name: 'AbortError' }
  ]) {
    const error = Object.assign(new Error('Declined'), { permissionDenied: true }, conflict)
    assert.equal(taskRequestRefusal(error, 'review'), null)
  }
  const inherited = Object.create(Object.assign(new Error('Declined'), { code: 'ERR_PERMISSION_DENIED' }))
  const getter = Object.defineProperty(new Error('Denied'), 'code', { get: () => assert.fail('do not invoke an error getter') })
  assert.equal(taskRequestRefusal(inherited, 'review'), null)
  const partial = Object.create(Object.assign(new Error('Interrupted'), { txid: 'ambiguous' }))
  assert.equal(taskRequestRefusal(Object.assign(partial, { code: 'ERR_PERMISSION_DENIED' }), 'review'), null)
  assert.equal(taskRequestRefusal(getter, 'review'), null)
})

test('only an explicit initial shortfall can direct a manual wallet top-up', () => {
  for (const fields of [
    { code: 7 }, { code: 'WERR_INSUFFICIENT_FUNDS' },
    { code: 7, totalSatoshisNeeded: 12, moreSatoshisNeeded: 3, isError: true }
  ]) {
    const error = Object.assign(new Error('Low balance'), fields)
    assert.equal(taskRequestRefusal(error, 'review'), 'funds')
    for (const phase of ['draft', 'signing', 'returned'] as const) {
      assert.equal(taskRequestRefusal(error, phase), null)
    }
  }
  for (const conflict of [
    { code: '7' }, { code: 5, name: 'WERR_INSUFFICIENT_FUNDS' }, { walletInterrupted: true },
    { txid: 'ambiguous' }, { reference: 'ambiguous' }, { permissionDenied: true }, { isError: false },
    { moreSatoshisNeeded: 1 }, { totalSatoshisNeeded: 3, moreSatoshisNeeded: 4 },
    { totalSatoshisNeeded: 2, moreSatoshisNeeded: 0 }, { name: 'TimeoutError' }
  ]) {
    assert.equal(taskRequestRefusal(Object.assign(new Error('Low balance'), { code: 7 }, conflict), 'review'), null)
  }
  assert.equal(taskRequestRefusal(new Error('Insufficient funds'), 'review'), null)
  assert.equal(taskRequestRefusal(Object.assign(new Error(), { name: 'WERR_INSUFFICIENT_FUNDS' }), 'review'), null)
})
