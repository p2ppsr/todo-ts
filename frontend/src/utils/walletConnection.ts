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

export function taskReadIssue(error: unknown): 'access-denied' | 'signed-out' | 'paused' | 'opening' | 'interrupted' | 'unavailable' {
  if (error instanceof Error) {
    const walletError = error as Error & { permissionDenied?: unknown, code?: unknown, errorCode?: unknown, walletInterrupted?: unknown }
    if (walletError.walletInterrupted === true) return 'interrupted'
    if (walletError.permissionDenied === true || walletError.code === 'ERR_PERMISSION_DENIED') return 'access-denied'
    if (walletError.errorCode === 'WALLET_NOT_AUTHENTICATED' || walletError.code === 'WALLET_NOT_AUTHENTICATED' || walletError.message === 'Sign in to your wallet to continue.') return 'signed-out'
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

// A wallet may have older outputs that the current profile cannot decrypt.
// Only the wallet's item-level decryption error permits a partial list.
// Denial, interruption, missing data or a changed wallet invalidate the read.
export async function readTaskRows<T, U>(outputs: T[], read: (output: T) => Promise<U>) {
  const results = await Promise.allSettled(outputs.map(read))
  const readable: U[] = []
  let unreadable = 0
  for (const result of results) {
    if (result.status === 'fulfilled') {
      readable.push(result.value)
      continue
    }
    const error: unknown = result.reason
    if (!(error instanceof Error) || error.message !== 'Decryption failed!' || taskReadIssue(error) !== 'unavailable') {
      throw error
    }
    unreadable++
  }
  return { readable, unreadable }
}
