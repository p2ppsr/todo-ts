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

// WebKit drops sessionStorage on a process restart. Keep the durable record
// content-free. Fall back to the old tab record for upgrades and private mode.
const stores = ['localStorage', 'sessionStorage'] as const

export function readTaskReview (): TaskReview | null {
  for (const store of stores) {
    try {
      const value = window[store].getItem(reviewKey)
      if (value === 'save' || value === 'completion') return value
    } catch { /* A browser may disable either store independently. */ }
  }
  return null
}

export function rememberTaskReview (value: TaskReview | null): boolean {
  let recorded = false
  for (const store of stores) {
    try {
      const storage = window[store]
      if (value === null) storage.removeItem(reviewKey)
      else storage.setItem(reviewKey, value)
      if (storage.getItem(reviewKey) === value) recorded = true
    } catch { /* Check the other store before reporting a failure. */ }
  }
  return recorded
}

// Leaving a prompt stops this page from taking the next step. It cannot
// cancel a payment already handed to the wallet or erase its review.
export function startTaskAttempt () {
  let stopped = false
  return {
    get stopped () { return stopped },
    stop () { stopped = true },
    async waitFor<T> (request: () => Promise<T>): Promise<T> {
      if (stopped) throw new Error('Stopped waiting for the wallet')
      const result = await request()
      if (stopped) throw new Error('Stopped waiting for the wallet')
      return result
    }
  }
}
