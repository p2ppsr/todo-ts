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

// Save just the kind of operation before handing it to the wallet. A page
// restart or an empty task list cannot establish what happened to a payment.
export type TaskReview = 'save' | 'completion'
const reviewKey = 'todo:check-wallet:v1'

export function readTaskReview (): TaskReview | null {
  try {
    const value = window.sessionStorage.getItem(reviewKey)
    return value === 'save' || value === 'completion' ? value : null
  } catch {
    return null
  }
}

export function rememberTaskReview (value: TaskReview | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(reviewKey)
    else window.sessionStorage.setItem(reviewKey, value)
  } catch {
    // In private storage modes the current screen still guards an uncertain result.
  }
}
