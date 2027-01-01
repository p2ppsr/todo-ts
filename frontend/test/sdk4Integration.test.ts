import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { Beef, LockingScript, MerklePath, PrivateKey, ProtoWallet, PushDrop, Spend, Transaction, UnlockingScript, Utils, WalletClient, type CreateActionArgs, type WalletInterface } from '@bsv/sdk'
import BabbageGo from '@babbage/go'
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

test('published SDK4 and Go preserve the complete encrypted task through typed BEEF, cold cache and redemption', async () => {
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
  const wrapped = new BabbageGo(client, { showModal: false, hangOnWalletErrors: false, advanced: { supportMetanetDevelopers: false } })
  const text = 'Pick up the book'
  const { ciphertext } = await wrapped.encrypt({ plaintext: Utils.toArray(text, 'utf8'), protocolID, keyID })
  const locking = await new PushDrop(wrapped).lock([Utils.toArray(namespace, 'utf8'), ciphertext], protocolID, keyID, 'self')
  const result = await wrapped.createAction({ description: 'Save a private task', outputs: [{ satoshis: 50, lockingScript: locking.toHex(), basket: 'todo tokens', outputDescription: 'Task deposit' }], options: { randomizeOutputs: false, ...taskBroadcast } })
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
  const prepared = await wrapped.createAction({ description: 'Complete a task', inputBEEF: reopened.beef, inputs: [{ outpoint: reopened.outpoint, inputDescription: 'Redeem task deposit', unlockingScriptLength: 73 }], options: { randomizeOutputs: false, ...taskBroadcast } })
  assert.ok(prepared.signableTransaction)
  const transaction = Transaction.fromBEEF(prepared.signableTransaction.tx)
  const unlock = await new PushDrop(wrapped).unlock(protocolID, keyID, 'self', 'all', false, reopened.sats, LockingScript.fromHex(reopened.lockingScript)).sign(transaction, 0)
  const final = await wrapped.signAction({ reference: prepared.signableTransaction.reference, spends: { 0: { unlockingScript: unlock.toHex() } }, options: taskBroadcast })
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
    const wrapped = new BabbageGo(new WalletClient({ signAction: async () => { signs++; throw new Error('Lost signing reply') } } as unknown as WalletInterface), { showModal: false, hangOnWalletErrors: false, advanced: { supportMetanetDevelopers: false } })
    assert.equal(rememberTaskReview('completion'), true)
    await assert.rejects(wrapped.signAction({ reference: 'c2F2ZWQ=', spends: { 0: { unlockingScript: '51' } } }), /Lost signing reply/)
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: store, sessionStorage: storage() } })
    assert.equal(readTaskReview(), 'completion')
    assert.equal(signs, 1)
  } finally { if (original) Object.defineProperty(globalThis, 'window', original); else Reflect.deleteProperty(globalThis, 'window') }
})

test('the funding client uses the same SDK4 graph for wallet identity and received BEEF', async () => {
  const require = createRequire(import.meta.url)
  const { SatoshiShopClient } = require('satoshi-shop-client')
  const cryptoWallet = new ProtoWallet(PrivateKey.fromRandom())
  const funding = source()
  const tx = new Transaction(1, [{ sourceTransaction: funding, sourceOutputIndex: 0, unlockingScript: UnlockingScript.fromASM('OP_1'), sequence: 0xffffffff }], [{ satoshis: 999, lockingScript: LockingScript.fromASM('OP_TRUE') }], 0)
  let imports = 0
  const client = new SatoshiShopClient(new WalletClient({ getPublicKey: cryptoWallet.getPublicKey.bind(cryptoWallet), internalizeAction: async (args: { tx: number[] }) => { imports++; assert.equal(Transaction.fromAtomicBEEF(args.tx).id('hex'), tx.id('hex')); return { accepted: true } } } as unknown as WalletInterface), 'https://funding.example')
  assert.equal(await client.makeAvailable(), (await cryptoWallet.getPublicKey({ identityKey: true })).publicKey)
  const result = await client.internalizeBuy({ tx: Utils.toHex(tx.toAtomicBEEF()), derivationPrefix: 'cHJlZml4', derivationSuffix: 'c3VmZml4', senderIdentityKey: (await cryptoWallet.getPublicKey({ identityKey: true })).publicKey })
  assert.equal(result.accepted, true)
  assert.equal(imports, 1)
})
