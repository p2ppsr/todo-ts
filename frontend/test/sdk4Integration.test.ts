import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Beef, HTTPWalletJSON, LockingScript, MerklePath, PrivateKey, ProtoWallet, PushDrop, Spend, Transaction, UnlockingScript, Utils, WalletClient, WalletWireProcessor, WalletWireTransceiver, WERR_INSUFFICIENT_FUNDS, type CreateActionArgs, type WalletInterface } from '@bsv/sdk'
import { taskReadIssue, taskReviewHint } from '../src/utils/walletConnection.ts'
import { readTaskBasketTransactions } from '../src/utils/taskBasket.ts'
import { parseTaskCache, serializeTaskCache } from '../src/utils/taskCache.ts'
import { readTaskReview, rememberTaskReview, submittedTask, taskBroadcast } from '../src/utils/taskDelivery.ts'

const protocolID = [0, 'todo list'] as const
const keyID = '1'
const namespace = '1ToDoDtKreEzbHYKFjmoBuduFmSXXUGZG'

function source() {
  const transaction = new Transaction(1, [{ sourceTXID: '00'.repeat(32), sourceOutputIndex: 0xffffffff, unlockingScript: UnlockingScript.fromASM('OP_1'), sequence: 0xffffffff }], [{ satoshis: 1000, lockingScript: LockingScript.fromASM('OP_TRUE') }], 0)
  transaction.merklePath = new MerklePath(1, [[{ offset: 0, hash: transaction.id('hex'), txid: true }]])
  return transaction
}

function storage() {
  const map = new Map<string, string>()
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v) }, removeItem: (k: string) => { map.delete(k) } }
}

test('published SDK4 preserves the complete encrypted task through typed BEEF, cold cache and redemption', async () => {
  const cryptoWallet = new ProtoWallet(PrivateKey.fromRandom())
  const funding = source()
  let saved: Transaction | undefined
  let partial: Transaction | undefined
  let creates = 0
  let signs = 0
  const backend = {
    encrypt: cryptoWallet.encrypt.bind(cryptoWallet), decrypt: cryptoWallet.decrypt.bind(cryptoWallet),
    getPublicKey: cryptoWallet.getPublicKey.bind(cryptoWallet), createSignature: cryptoWallet.createSignature.bind(cryptoWallet),
    createAction: async (args: CreateActionArgs) => {
      creates++
      assert.equal(args.options?.acceptDelayedBroadcast, false)
      assert.equal(args.outputs?.length ?? 0, args.inputs ? 0 : 1, 'no developer/platform fee output added')
      if (!args.inputs) {
        assert.equal(args.outputs?.[0].satoshis, 50)
        saved = new Transaction(1, [{ sourceTransaction: funding, sourceOutputIndex: 0, unlockingScript: UnlockingScript.fromASM('OP_1'), sequence: 0xffffffff }], [{ satoshis: 50, lockingScript: LockingScript.fromHex(args.outputs![0].lockingScript!) }], 0)
        return { txid: saved.id('hex'), tx: new Uint8Array(saved.toAtomicBEEF()) }
      }
      assert.ok(saved)
      const original = Transaction.fromAtomicBEEF(args.inputBEEF!)
      assert.equal(original.id('hex'), saved.id('hex'))
      assert.equal(args.inputs[0].outpoint, saved.id('hex') + '.0')
      partial = new Transaction(1, [{ sourceTransaction: original, sourceOutputIndex: 0, unlockingScript: new UnlockingScript(), sequence: 0xffffffff }], [{ satoshis: 49, lockingScript: LockingScript.fromASM('OP_TRUE') }], 0)
      return { signableTransaction: { reference: 'c2F2ZWQtdGFzaw==', tx: new Uint8Array(partial.toBEEF()) } }
    },
    listOutputs: async () => ({ totalOutputs: 1, outputs: [{ outpoint: saved!.id('hex') + '.0', satoshis: 50, lockingScript: saved!.outputs[0].lockingScript.toHex(), spendable: true }], BEEF: new Uint8Array(saved!.toBEEF()) }),
    signAction: async (args: { reference: string, spends: Record<string, { unlockingScript: string }> }) => {
      signs++
      assert.equal(args.reference, 'c2F2ZWQtdGFzaw==')
      assert.ok(partial && saved)
      partial.inputs[0].unlockingScript = UnlockingScript.fromHex(args.spends[0].unlockingScript)
      const spend = new Spend({ sourceTXID: saved.id('hex'), sourceOutputIndex: 0, sourceSatoshis: 50, lockingScript: saved.outputs[0].lockingScript, transactionVersion: partial.version, otherInputs: [], outputs: partial.outputs, inputIndex: 0, unlockingScript: partial.inputs[0].unlockingScript, inputSequence: 0xffffffff, lockTime: partial.lockTime })
      assert.equal(spend.validate(), true, 'independent script interpreter accepts real PushDrop signature')
      return { txid: partial.id('hex'), tx: new Uint8Array(partial.toAtomicBEEF()) }
    }
  }
  const client = new WalletClient(backend as unknown as WalletInterface)
  const text = 'Pick up the book'
  const { ciphertext } = await client.encrypt({ plaintext: Utils.toArray(text, 'utf8'), protocolID, keyID })
  const locking = await new PushDrop(client).lock([Utils.toArray(namespace, 'utf8'), ciphertext], protocolID, keyID, 'self')
  const result = await client.createAction({ description: 'Save a private task', outputs: [{ satoshis: 50, lockingScript: locking.toHex(), basket: 'todo tokens', outputDescription: 'Task deposit' }], options: { randomizeOutputs: false, ...taskBroadcast } })
  assert.ok(result.tx instanceof Uint8Array)
  assert.equal(submittedTask(result), saved!.id('hex'))
  const task = { task: text, sats: 50, outpoint: saved!.id('hex') + '.0', lockingScript: locking.toHex(), beef: result.tx, savedAt: 1 }
  const reopened = parseTaskCache(serializeTaskCache({ [text]: task }))[text]
  assert.ok(Array.isArray(reopened.beef))
  const inventory = await client.listOutputs({ basket: 'todo tokens', include: 'entire transactions', limit: 1000 })
  const basket = readTaskBasketTransactions(inventory)
  assert.ok(basket instanceof Beef)
  const retrieved = Transaction.fromAtomicBEEF(basket.toBinaryAtomic(saved!.id('hex')))
  const fields = PushDrop.decode(retrieved.outputs[0].lockingScript).fields
  const { plaintext } = await client.decrypt({ ciphertext: fields[1], protocolID, keyID })
  assert.equal(Utils.toUTF8(plaintext), text)
  const prepared = await client.createAction({ description: 'Complete a task', inputBEEF: reopened.beef, inputs: [{ outpoint: reopened.outpoint, inputDescription: 'Redeem task deposit', unlockingScriptLength: 73 }], options: { randomizeOutputs: false, ...taskBroadcast } })
  assert.ok(prepared.signableTransaction)
  const transaction = Transaction.fromBEEF(prepared.signableTransaction.tx)
  const unlock = await new PushDrop(client).unlock(protocolID, keyID, 'self', 'all', false, reopened.sats, LockingScript.fromHex(reopened.lockingScript)).sign(transaction, 0)
  const final = await client.signAction({ reference: prepared.signableTransaction.reference, spends: { 0: { unlockingScript: unlock.toHex() } }, options: taskBroadcast })
  assert.equal(submittedTask(final), partial!.id('hex'))
  assert.equal(creates, 2)
  assert.equal(signs, 1)
})

test('a lost SDK4 signing response retains the original payment review after restart', async () => {
  const store = storage()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: store, sessionStorage: store } })
  let signs = 0
  try {
    const client = new WalletClient({ signAction: async () => { signs++; throw new Error('Lost signing reply') } } as unknown as WalletInterface)
    assert.equal(rememberTaskReview('completion'), true)
    await assert.rejects(client.signAction({ reference: 'c2F2ZWQ=', spends: { 0: { unlockingScript: '51' } } }), /Lost signing reply/)
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: store, sessionStorage: storage() } })
    assert.equal(readTaskReview(), 'completion')
    assert.equal(signs, 1)
  } finally { if (original) Object.defineProperty(globalThis, 'window', original); else Reflect.deleteProperty(globalThis, 'window') }
})

test('HTTP and embedded SDK errors are only hints, including when the bridge strips a transaction ID', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  try {
    const txid = 'ab'.repeat(32)
    for (const [expected, http, embedded] of [
      ['denied', { code: 'ERR_PERMISSION_DENIED', message: 'Denied' }, { code: 1, permissionDenied: true }],
      ['funds', { code: 7, isError: true, totalSatoshisNeeded: 5, moreSatoshisNeeded: 4 }, { code: 7 }],
      ['denied', { code: 'ERR_PERMISSION_DENIED', message: 'Denied', txid }, { code: 1, permissionDenied: true, txid }],
      ['funds', { code: 7, isError: true, totalSatoshisNeeded: 5, moreSatoshisNeeded: 4, txid }, { code: 7, txid }],
      [null, { message: 'Insufficient funds' }, { code: 1, walletInterrupted: true }]
    ] as const) {
      let attempts = 0
      const desktop = new WalletClient(new HTTPWalletJSON('todo.example', undefined, async () => {
        attempts++
        return Response.json(http, { status: 400 })
      }))
      // The injected bridge exposes only these three fields on rejected calls.
      const CWI = { createAction: async () => {
        attempts++
        const { code, permissionDenied, walletInterrupted } = embedded as Record<string, unknown>
        throw Object.assign(new Error('Wallet error'), { code },
          permissionDenied && { permissionDenied }, walletInterrupted && { walletInterrupted })
      } }
      Object.defineProperty(globalThis, 'window', { configurable: true, value: { CWI } })
      for (const client of [desktop, new WalletClient('window.CWI')]) {
        await assert.rejects(client.createAction({ description: 'Save a task' }), error => {
          assert.ok(error instanceof Error)
          assert.equal('txid' in error, false)
          assert.equal(taskReviewHint(error), expected)
          return true
        })
      }
      assert.equal(attempts, 2)
    }
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('a desktop pre-login 503 remains an unavailable read, never an empty list or an automatic retry', async () => {
  const calls: string[] = []
  const desktop = new WalletClient(new HTTPWalletJSON('todo.example', undefined, async url => {
    calls.push(new URL(String(url)).pathname)
    return Response.json({ code: 'WALLET_NOT_AUTHENTICATED', message: 'Sign in to Metanet.' }, { status: 503 })
  }))
  await assert.rejects(desktop.listOutputs({ basket: 'todo tokens' }), error => taskReadIssue(error) === 'unavailable')
  assert.deepEqual(calls, ['/listOutputs'])
})

test('desktop binary transport retains typed shortages but strips a plain permission code to unknown', async () => {
  for (const [rejection, expected] of [
    [new WERR_INSUFFICIENT_FUNDS(7, 2), 'funds'],
    [Object.assign(new WERR_INSUFFICIENT_FUNDS(7, 2), { txid: 'ab'.repeat(32) }), 'funds'],
    [Object.assign(new Error('Permission denied.'), { code: 'ERR_PERMISSION_DENIED' }), null],
    [new Error('Connection lost'), null]
  ] as const) {
    let attempts = 0
    const processor = new WalletWireProcessor({
      createAction: async () => { attempts++; throw rejection }
    } as unknown as WalletInterface)
    const wallet = new WalletClient(new WalletWireTransceiver(processor), 'todo.example')
    await assert.rejects(wallet.createAction({ description: 'Save a task' }), error => {
      assert.equal(taskReviewHint(error), expected)
      return true
    })
    assert.equal(attempts, 1)
  }
})
