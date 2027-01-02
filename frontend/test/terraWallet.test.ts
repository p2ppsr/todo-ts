import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requireTerraWallet, TerraWalletRequired } from '../src/utils/terraWallet.ts'

const block = '00000020a453e000e21dd52569609a4cc10d2a4f2a8a2e00b8678b471d17186a00000000586dc28762b76c261e0f8304019f53e4fc4c5ed95d77e13185a86af656b2da055d93c46affff001d00a87231'
const terra = {
  getNetwork: async () => ({ network: 'testnet' as const }),
  getHeaderForHeight: async ({ height }: { height: number }) => {
    assert.equal(height, 35000)
    return { header: block }
  }
}

test('Terra QA accepts the Terra checkpoint and rejects mainnet, legacy testnet and missing proof', async () => {
  await requireTerraWallet(terra)
  await assert.rejects(requireTerraWallet({ ...terra, getNetwork: async () => ({ network: 'mainnet' }) }), TerraWalletRequired)
  await assert.rejects(requireTerraWallet({ ...terra, getHeaderForHeight: async () => ({ header: '00'.repeat(80) }) }), /Switch your wallet to Terra Testnet/)
  await assert.rejects(requireTerraWallet({ ...terra, getHeaderForHeight: async () => { throw new Error('unavailable') } }), /Switch your wallet to Terra Testnet/)
})
