import { WalletClient } from '@bsv/sdk'

interface WalletPage {
  CWI?: object
  ReactNativeWebView?: { postMessage?: (message: string) => void }
}

export function connectTodoWallet(page: Window & WalletPage) {
  const embedded = typeof page.ReactNativeWebView?.postMessage === 'function'
  // An installed native bridge need not win the SDK's automatic discovery race.
  const wallet = new WalletClient(embedded && page.CWI ? 'window.CWI' : 'auto')
  return { wallet, embedded }
}

export function taskReadIssue(error: unknown): 'access-denied' | 'paused' | 'opening' | 'interrupted' | 'unavailable' {
  if (error instanceof Error) {
    const walletError = error as Error & { permissionDenied?: unknown, code?: unknown, walletInterrupted?: unknown }
    if (walletError.walletInterrupted === true) return 'interrupted'
    if (walletError.permissionDenied === true || walletError.code === 'ERR_PERMISSION_DENIED') return 'access-denied'
    if (/^(?:wallet (?:profile is changing|is not ready yet)|your wallet is opening or changing profiles)\b/i.test(walletError.message)) return 'opening'
    if (/^(this app is paused on this device|wallet access is paused for this site)\b/i.test(walletError.message)) return 'paused'
  }
  return 'unavailable'
}

// A signed transaction can outlive a lost response. Only the wallet's explicit
// pre-sign permission result can safely leave a task ready to submit again.
export function taskRequestDeclined(error: unknown, phase: 'draft' | 'review' | 'signing' | 'returned'): boolean {
  return (phase === 'draft' || phase === 'review') && taskReadIssue(error) === 'access-denied' && error instanceof Error &&
    !['txid', 'tx', 'sendWithResults', 'signableTransaction', 'reference'].some(key => key in error)
}

// Cold starts can outlast the first ten seconds. Bound the extra wait to
// 24.5 seconds per read, never replaying a denied request or a wallet write.
const restoreRetryDelays = [1500, 3000, 5000, 5000, 5000, 5000]

export async function readRestoringWallet<T>(read: () => Promise<T>, pause = (delay: number) => new Promise<void>(resolve => setTimeout(resolve, delay))): Promise<T> {
  for (const delay of restoreRetryDelays) {
    try {
      return await read()
    } catch (error) {
      if (taskReadIssue(error) !== 'opening') throw error
      await pause(delay)
    }
  }
  return await read()
}
