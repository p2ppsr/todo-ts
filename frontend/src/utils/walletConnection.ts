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
