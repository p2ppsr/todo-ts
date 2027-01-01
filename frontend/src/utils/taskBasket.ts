import { Beef, type ListOutputsResult } from '@bsv/sdk'

export function readTaskBasketTransactions (result: ListOutputsResult): Beef | null {
  if (!Array.isArray(result.outputs) || result.totalOutputs !== result.outputs.length) {
    throw new Error('The wallet returned an incomplete task list')
  }
  if (result.outputs.length === 0 && result.totalOutputs === 0) return null
  if (result.BEEF === undefined) {
    throw new Error('Wallet did not return transaction data for the ToDo tasks')
  }
  return Beef.fromBinary(result.BEEF)
}
