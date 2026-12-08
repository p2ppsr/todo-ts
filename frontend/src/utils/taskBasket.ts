import { Beef, type ListOutputsResult } from '@bsv/sdk'

export function readTaskBasketTransactions (result: ListOutputsResult): Beef | null {
  if (result.outputs.length === 0 && result.totalOutputs === 0) return null
  if (result.BEEF === undefined) {
    throw new Error('Wallet did not return transaction data for the ToDo tasks')
  }
  return Beef.fromBinary(result.BEEF)
}
