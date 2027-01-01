import { Beef, Transaction } from '@bsv/sdk'
import type { Task } from '../types/types'

export interface CachedTask extends Task { savedAt: number }
export type TaskCache = Record<string, CachedTask>

function bytes(value: unknown): number[] | undefined {
  if (value instanceof Uint8Array) return Array.from(value)
  if (!Array.isArray(value) || value.length === 0 || !value.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) return undefined
  return value.slice()
}

export function parseTaskCache(raw: string): TaskCache {
  const input: unknown = JSON.parse(raw)
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return {}
  const entries: [string, CachedTask][] = []
  for (const [key, value] of Object.entries(input)) {
    if (value === null || typeof value !== 'object') continue
    const task = value as Partial<CachedTask>
    const beef = bytes(task.beef)
    if (key !== task.task || typeof task.task !== 'string' || !Number.isFinite(task.savedAt) ||
      !Number.isSafeInteger(task.sats) || Number(task.sats) < 1 ||
      typeof task.outpoint !== 'string' || !/^[a-f0-9]{64}\.(?:0|[1-9]\d*)$/i.test(task.outpoint) ||
      typeof task.lockingScript !== 'string' || !/^(?:[a-f0-9]{2})+$/i.test(task.lockingScript) || beef === undefined) continue
    try {
      Beef.fromBinaryStrict(beef)
      const transaction = Transaction.fromAtomicBEEF(beef)
      const [txid, indexText] = task.outpoint.split('.')
      const index = Number(indexText)
      const output = transaction.outputs[index]
      if (transaction.id('hex') !== txid || !Number.isSafeInteger(index) || output?.satoshis !== task.sats || output.lockingScript.toHex() !== task.lockingScript) continue
    } catch { continue }
    entries.push([key, { task: task.task, savedAt: Number(task.savedAt), sats: Number(task.sats), outpoint: task.outpoint, lockingScript: task.lockingScript, beef }])
  }
  return Object.fromEntries(entries)
}

export function serializeTaskCache(cache: TaskCache): string {
  return JSON.stringify(Object.fromEntries(Object.entries(cache)
    .sort(([, left], [, right]) => right.savedAt - left.savedAt)
    .slice(0, 20)
    .map(([key, task]) => [key, { ...task, beef: bytes(task.beef) }])))
}
