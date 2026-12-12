// A wallet can show the first input or output as the reason for approval.
// Keep both surfaces explicit and keep the private task title out of metadata.
export const taskWalletLabels = {
  save: { action: 'Save a ToDo task', detail: 'Save task and set aside deposit' },
  complete: { action: 'Complete a ToDo task', detail: 'Complete task and release deposit' }
} as const
