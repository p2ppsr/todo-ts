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

const restoreRetryDelays = [1500, 3000, 5000]

export async function readRestoringWallet<T>(read: () => Promise<T>, pause = (delay: number) => new Promise<void>(resolve => setTimeout(resolve, delay))): Promise<T> {
  for (const delay of restoreRetryDelays) {
    try {
      return await read()
    } catch (error) {
      if (!(error instanceof Error) || !/^wallet (profile is changing|is not ready yet)\b/i.test(error.message)) throw error
      await pause(delay)
    }
  }
  return await read()
}
