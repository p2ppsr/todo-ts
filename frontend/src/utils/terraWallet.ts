import { Hash, Utils, type WalletInterface } from '@bsv/sdk'

const TERRA_HEIGHT = 35000
const TERRA_HASH = '000000003aa3d93df736467e9db7386d56d0fd85fbe8f54fe087198c3de588d2'

export class TerraWalletRequired extends Error {}

export async function requireTerraWallet(wallet: Pick<WalletInterface, 'getNetwork' | 'getHeaderForHeight'>): Promise<void> {
  try {
    const { network } = await wallet.getNetwork({})
    if (network === 'testnet') {
      const { header } = await wallet.getHeaderForHeight({ height: TERRA_HEIGHT })
      if (/^[0-9a-f]{160}$/i.test(header) &&
          Utils.toHex(Hash.hash256(Utils.toArray(header, 'hex')).reverse()) === TERRA_HASH) return
    }
  } catch {
    // Wallets that cannot prove the selected chain must not approve this test.
  }
  throw new TerraWalletRequired('Switch your wallet to Terra Testnet before creating or completing a task.')
}
