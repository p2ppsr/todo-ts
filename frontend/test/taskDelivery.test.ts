import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readTaskReview, rememberTaskReview, startTaskAttempt, submittedTask, taskBroadcast } from '../src/utils/taskDelivery.ts'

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

test('the tab remembers only the pending operation until reviewed', () => {
  const data = new Map<string, string>()
  const sessionStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { sessionStorage } })
  try {
    assert.equal(readTaskReview(), null)
    for (const kind of ['save', 'completion'] as const) {
      rememberTaskReview(kind)
      assert.deepEqual([...data.values()], [kind])
      assert.equal(readTaskReview(), kind)
      rememberTaskReview(null)
      assert.equal(readTaskReview(), null)
    }
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { get sessionStorage () { throw new Error('Unavailable') } } })
    assert.doesNotThrow(() => rememberTaskReview('save'))
    assert.equal(readTaskReview(), null)
  } finally {
    if (original !== undefined) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('a fresh WebView retains just the kind of the interrupted action across a process restart', () => {
  const data = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  function restart () {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage, sessionStorage: {
      getItem: () => null, setItem: () => {}, removeItem: () => {}
    } } })
  }
  try {
    restart()
    for (const kind of ['save', 'completion'] as const) {
      rememberTaskReview(kind)
      restart()
      assert.equal(readTaskReview(), kind)
      assert.deepEqual([...data.values()], [kind])
      rememberTaskReview(null)
      restart()
      assert.equal(readTaskReview(), null)
      assert.equal(data.size, 0)
    }
  } finally {
    if (original !== undefined) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('leaving an unresponsive wallet preserves review and stops late results from signing or clearing a newer action', async () => {
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } })
  try {
    const attempt = startTaskAttempt()
    let respond!: () => void
    let signs = 0
    rememberTaskReview('completion')
    const stalled = attempt.waitFor(() => new Promise<void>(resolve => { respond = resolve })).then(() => {
      signs++
      rememberTaskReview(null)
    })
    attempt.stop()
    assert.equal(readTaskReview(), 'completion')
    rememberTaskReview('save')
    respond()
    await assert.rejects(stalled, /Stopped waiting/)
    await assert.rejects(attempt.waitFor(async () => { signs++ }), /Stopped waiting/)
    assert.equal(readTaskReview(), 'save')
    assert.equal(signs, 0)
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
