import type { CreateActionResult, SignActionResult } from '@bsv/sdk'

// A wallet can accept a local write without a running delivery worker.
// Ask for the result at the step that actually signs each transaction.
export const taskBroadcast = { acceptDelayedBroadcast: false } as const

export function submittedTask (result: CreateActionResult | SignActionResult): string | null {
  const id = result?.txid
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/i.test(id) || ('signableTransaction' in result && result.signableTransaction != null)) return null
  // sendWithResults is optional when no other transactions were batched.
  const reports = result.sendWithResults
  if (reports !== undefined && (!Array.isArray(reports) || reports.some(r => r?.txid !== id || r.status !== 'unproven'))) return null
  return id
}
