/// <reference types="vite/client" />
/**
 * Main React component for the ToDo app.
 * 
 * This app demonstrates Action Oriented Programming (AOP), and covers BSV tokenization and encryption workflows using:
 * - BRC-2 encryption/decryption
 * - Token Locking/Unlocking Script creation via PushDrop
 * - Bitcoin transactions via createAction and signAction
 * 
 * Protocol IDs used: `[0, 'todo list']`, keyID: `'1'`.
 */
import React, { useState, useEffect, useRef, type FormEvent, type ChangeEvent } from 'react'
import { toast } from 'react-toastify'
import {
  Alert, AppBar, Toolbar, List, ListItem, ListItemText, ListItemIcon, Dialog,
  DialogTitle, DialogContent, DialogContentText, DialogActions, TextField,
  Button, Fab, LinearProgress, Typography, IconButton, Grid
} from '@mui/material'
import { styled } from '@mui/system'
import AddIcon from '@mui/icons-material/Add'
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank'
import GitHubIcon from '@mui/icons-material/GitHub'
import { PushDrop, Utils, Transaction, LockingScript, type WalletOutput, WalletProtocol } from '@bsv/sdk'
import { type Task } from './types/types'
import { readTaskReview, rememberTaskReview, startTaskAttempt, submittedTask, taskBroadcast, type TaskReview } from './utils/taskDelivery'
import { taskWalletLabels } from './utils/taskWalletLabels'
import { parseTaskCache, serializeTaskCache, type TaskCache } from './utils/taskCache'
import { readTaskBasketTransactions } from './utils/taskBasket'
import { requireTerraWallet, TerraWalletRequired } from './utils/terraWallet'
import { connectTodoWallet, readRestoringWallet, readTaskRows, taskReadIssue, taskReviewHint } from './utils/walletConnection'
// This stylesheet also uses this for theming.
import './App.scss'

// This is the namespace address for the ToDo protocol
const TODO_PROTO_ADDR = '1ToDoDtKreEzbHYKFjmoBuduFmSXXUGZG'
const PROTOCOL_ID: WalletProtocol = [0, 'todo list']
const KEY_ID = '1'
const TERRA_QA = import.meta.env.MODE === 'terra-qa'
const DEFAULT_CREATE_AMOUNT = 1 // SAT
const P0_PREFILL_TASK_PARAM = 'p0Task'
const P0_PREFILL_AMOUNT_PARAM = 'p0Amount'
const P0_PREFILL_OPEN_PARAM = 'p0OpenCreate'
const P0_IMMEDIATE_BROADCAST_PARAM = 'p0ImmediateBroadcast'
const P0_COMPLETE_TASK_PARAM = 'p0CompleteTask'
const P0_TASK_CACHE_KEY = 'todo-ts:p0-task-cache:v1'
const readP0TaskCache = (): TaskCache => {
  try {
    const rawCache = window.localStorage.getItem(P0_TASK_CACHE_KEY)
    if (rawCache === null) return {}
    return parseTaskCache(rawCache)
  } catch (error) {
    console.warn('Failed to read P0 task cache:', error)
    return {}
  }
}

const writeP0TaskCache = (cache: TaskCache): void => {
  try {
    window.localStorage.setItem(P0_TASK_CACHE_KEY, serializeTaskCache(cache))
  } catch (error) {
    console.warn('Failed to write P0 task cache:', error)
  }
}

const cacheP0Task = (task: Task): void => {
  const cache = readP0TaskCache()
  cache[task.task] = {
    ...task,
    savedAt: Date.now()
  }
  writeP0TaskCache(cache)
}

const getP0CachedTask = (taskName: string): Task | null => {
  const cache = readP0TaskCache()
  if (!Object.prototype.hasOwnProperty.call(cache, taskName)) return null
  const cachedTask = cache[taskName]
  const { savedAt: _savedAt, ...task } = cachedTask
  return task
}

const removeP0CachedTask = (taskName: string): void => {
  const cache = readP0TaskCache()
  if (cache[taskName] === undefined) return
  delete cache[taskName]
  writeP0TaskCache(cache)
}

const shouldBypassInitialTaskLoad = (): boolean => {
  const params = new URLSearchParams(window.location.search)
  return (
    params.has(P0_PREFILL_TASK_PARAM) ||
    params.has(P0_PREFILL_AMOUNT_PARAM) ||
    params.has(P0_PREFILL_OPEN_PARAM) ||
    params.has(P0_COMPLETE_TASK_PARAM)
  )
}

// These are some basic styling rules for the React application.
// We are using MUI (https://mui.com) for all of our UI components (i.e. buttons and dialogs etc.).
const NoItems = styled(Grid)({
  margin: 'auto',
  textAlign: 'center',
  marginTop: '3em',
  padding: '0 1rem'
})

const AddMoreFab = styled(Fab)({
  position: 'fixed',
  right: '1em',
  bottom: 'max(1rem, env(safe-area-inset-bottom))',
  zIndex: 10
})

const LoadingBar = styled(LinearProgress)({
  margin: '1em'
})

const GitHubIconStyle = styled(IconButton)({
  color: '#ffffff'
})

const TaskDialog = styled(Dialog)({
  '& .MuiDialog-paper': { margin: 16, maxHeight: 'calc(100% - 32px)', overflowWrap: 'anywhere' },
  '& .MuiDialogActions-root': { flexWrap: 'wrap', gap: 8, padding: 16 },
  '& .MuiButton-root': { minHeight: 44, margin: 0, wordBreak: 'normal', overflowWrap: 'normal' },
  '& .MuiDialogContent-root [role="status"]': { padding: 12, backgroundColor: 'rgba(0,0,0,.22)', borderRadius: 4, outlineOffset: 3 },
  '& summary': { minHeight: 44, paddingTop: 10, cursor: 'pointer' }
})

const { wallet: walletClient, embedded } = connectTodoWallet(window)

const App: React.FC = () => {
  // These are some state variables that control the app's interface.
  const [unconfirmed, setUnconfirmed] = useState<TaskReview | null>(readTaskReview)
  const [checkedTasks, setCheckedTasks] = useState(false)
  const reviewing = useRef<ReturnType<typeof startTaskAttempt> | null>(null)
  const dispatched = useRef<TaskReview | null>(null)
  const reading = useRef(false)
  const [hint, setHint] = useState<ReturnType<typeof taskReviewHint>>(null)
  const [notice, setNotice] = useState('')
  const feedback = useRef<HTMLParagraphElement>(null)
  const waitingStatus = useRef<HTMLParagraphElement>(null)
  const [createOpen, setCreateOpen] = useState<boolean>(false)
  const taskDraft = useRef('')
  const taskInput = useRef<HTMLTextAreaElement>(null)
  const [createAmount, setCreateAmount] = useState<number>(DEFAULT_CREATE_AMOUNT)
  const [createLoading, setCreateLoading] = useState<boolean>(false)
  const [unreadable, setUnreadable] = useState(0)
  const [tasksLoading, setTasksLoading] = useState<boolean>(true)
  const [tasksLoadIssue, setTasksLoadIssue] = useState<ReturnType<typeof taskReadIssue> | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])
  const [completeOpen, setCompleteOpen] = useState<boolean>(false)
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [completeLoading, setCompleteLoading] = useState<boolean>(false)
  const [p0CompleteTask, setP0CompleteTask] = useState<string | null>(null)
  const [createIsP0, setCreateIsP0] = useState<boolean>(false)
  const [completeIsP0, setCompleteIsP0] = useState<boolean>(false)
  const [tasksLoadAttempted, setTasksLoadAttempted] = useState<boolean>(false)
  const [p0BypassInitialLoad] = useState<boolean>(shouldBypassInitialTaskLoad)

  useEffect(() => {
    if (createLoading || completeLoading) waitingStatus.current?.focus()
  }, [createLoading, completeLoading])

  useEffect(() => {
    if (notice && feedback.current) {
      feedback.current.focus({ preventScroll: true })
      feedback.current.scrollIntoView({ block: 'center' })
    }
  }, [notice])

  useEffect(() => {
    let lastHandledSearch = ''

    const applyP0Params = () => {
      const search = window.location.search
      if (!search.includes('p0') || search === lastHandledSearch) return
      lastHandledSearch = search

      const params = new URLSearchParams(window.location.search)
      const task = params.get(P0_PREFILL_TASK_PARAM)
      const amount = params.get(P0_PREFILL_AMOUNT_PARAM)
      const completeTask = params.get(P0_COMPLETE_TASK_PARAM)
      const shouldOpen = params.get(P0_PREFILL_OPEN_PARAM) === '1' || task !== null || amount !== null
      if (readTaskReview() !== null || (!shouldOpen && completeTask === null)) return

      if (completeTask !== null) {
        setCompleteOpen(false)
        setSelectedTask(null)
        setP0CompleteTask(completeTask)
        setCompleteIsP0(true)
      }
      if (shouldOpen && task !== null) {
        taskDraft.current = task
        if (taskInput.current) taskInput.current.value = task
      }
      if (shouldOpen && amount !== null) {
        const parsedAmount = Number(amount)
        if (Number.isFinite(parsedAmount) && parsedAmount >= 1) {
          setCreateAmount(parsedAmount)
        }
      }
      if (shouldOpen) {
        setCreateIsP0(true)
        setCreateOpen(true)
      }

      params.delete(P0_PREFILL_TASK_PARAM)
      params.delete(P0_PREFILL_AMOUNT_PARAM)
      params.delete(P0_PREFILL_OPEN_PARAM)
      params.delete(P0_IMMEDIATE_BROADCAST_PARAM)
      params.delete(P0_COMPLETE_TASK_PARAM)
      const nextSearch = params.toString()
      const nextUrl = `${window.location.pathname}${nextSearch.length > 0 ? `?${nextSearch}` : ''}${window.location.hash}`
      window.history.replaceState(null, '', nextUrl)
    }

    applyP0Params()
    const interval = window.setInterval(applyP0Params, 250)
    window.addEventListener('popstate', applyP0Params)
    window.addEventListener('hashchange', applyP0Params)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener('popstate', applyP0Params)
      window.removeEventListener('hashchange', applyP0Params)
    }
  }, [])

  useEffect(() => {
    if (p0CompleteTask === null || tasksLoading || unconfirmed !== null) return

    const cachedTask = getP0CachedTask(p0CompleteTask)
    if (cachedTask !== null) {
      setSelectedTask(cachedTask)
      setCompleteOpen(true)
      setP0CompleteTask(null)
      return
    }

    const task = tasks.find(candidate => candidate.task === p0CompleteTask)
    if (task === undefined) {
      if (!tasksLoadAttempted) {
        void loadTasks()
        return
      }
      setP0CompleteTask(null)
      return
    }

    setSelectedTask(task)
    setCompleteOpen(true)
    setP0CompleteTask(null)
  }, [p0CompleteTask, tasks, tasksLoading, tasksLoadAttempted, unconfirmed])

  const stopWaiting = () => {
    reviewing.current?.stop()
    reviewing.current = null
    setCreateLoading(false)
    setCompleteLoading(false)
    const pending = dispatched.current ?? readTaskReview()
    dispatched.current = null
    if (pending) {
      setCreateOpen(false)
      setCompleteOpen(false)
      setUnconfirmed(pending)
    } else {
      setNotice('Task not saved. No payment was made.')
    }
  }

  const waiting = <>
    <Typography role='status' align='center' tabIndex={-1} ref={waitingStatus}>Waiting for your wallet…</Typography>
    <LoadingBar aria-label="Waiting for your wallet" />
    <DialogActions><Button onClick={stopWaiting}>Stop waiting</Button></DialogActions>
  </>

  // Recheck at submission in case another tab started a wallet request.
  const beginTaskReview = (kind: TaskReview): boolean => {
    const pending = readTaskReview()
    if (pending === null && rememberTaskReview(kind)) {
      dispatched.current = kind
      return true
    }
    setCreateLoading(false)
    if (pending !== null) {
      setCreateOpen(false)
      setCompleteOpen(false)
      setCheckedTasks(false)
      setUnconfirmed(pending)
    } else {
      toast.error('Enable browser storage to continue. Nothing was sent.')
    }
    return false
  }

  /**
   * Handle submission of a new ToDo task.
   * Encrypts the task text and creates a PushDrop token locked for the current user.
   */
  const handleCreateSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault() // Stop the HTML form from reloading the page.
    if (createLoading || unconfirmed !== null || reviewing.current || reading.current) return
    const attempt = startTaskAttempt()
    setNotice('')
    try {
      const createTask = taskInput.current?.value ?? taskDraft.current
      if (createTask.trim() === '') {
        toast.error('Enter a task to complete.')
        return
      }
      if (!Number.isSafeInteger(createAmount) || createAmount < 1) {
        toast.error('Enter a whole amount of at least 1 sat.')
        return
      }

      // Now, we start a loading bar before the encryption and heavy lifting.
      reviewing.current = attempt
      setCreateLoading(true)

      // We can take the user's input from the text field (their new task), and
      // encrypt it with a key that only they have. When we put the encrypted
      // value into a ToDo Bitcoin token, only the same user can get it back
      // later on, after creation.
      if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
      const encryptedTask = (await attempt.waitFor(() => walletClient.encrypt({
        // The plaintext for encryption is what the user put into the text field.
        // encrypt() expects an array of numbers. The BSV provides toArray(), a utility function that creates a number array from a string.
        plaintext: Utils.toArray(createTask, 'utf8'),
        // The protocolID and keyID are important. When users encrypt things, they can do so in different contexts. 
        // The protocolID is the "context" in which a user has encrypted something. When your app uses a new protocol, it can only do so with the permission of the user.
        protocolID: PROTOCOL_ID,
        // The keyID can be used to enable multiple keys for different
        // operations within the same protocol.
        keyID: KEY_ID
        // We'll need to use the exact same protocolID and keyID later,
        // when we want to decrypt the ToDo list items.Otherwise, the
        // decryption would fail.
      }))).ciphertext

      // Here's the part where we create the new Bitcoin token.
      // This uses a class called PushDrop, which lets you attach data
      // payloads to Bitcoin token outputs.Then, you can redeem / unlock the
      // tokens later.
      const pushdrop = new PushDrop(walletClient)
      if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
      const bitcoinOutputScript = await attempt.waitFor(() => pushdrop.lock(
        [ // The "fields" are the data payload to attach to the token.
          Utils.toArray(TODO_PROTO_ADDR, 'utf8'),
          encryptedTask // TODO task (encrypted)
        ],
        // The same "todo list" protocol and key ID can be used to sign and
        // lock this new Bitcoin PushDrop token.
        PROTOCOL_ID,
        KEY_ID,
        'self'
      ))

      // Now that we have the output script for our ToDo Bitcoin token, we can
      // add it to a Bitcoin transaction (a.k.a. "Action"), and register the
      // new token with the blockchain. On the MetaNet, Actions are anything
      // that a user does, and all Actions take the form of Bitcoin
      // transactions.
      if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
      if (!beginTaskReview('save')) return
      const newToDoToken = await attempt.waitFor(() => walletClient.createAction({
        // This Bitcoin transaction ("Action" with a capital A) has one output,
        // because it has led to the creation of a new Bitcoin token. The token
        // that gets created represents our new ToDo list item.
        outputs: [{
          // The output script for this token was created by PushDrop library,
          // which you can see above.
          lockingScript: bitcoinOutputScript.toHex(),
          // The output amount is how much Bitcoin (measured in "satoshis")
          // this token is worth. We use the value that the user entered in the
          // dialog box.
          satoshis: Number(createAmount),
          // We can put the new output into a "basket" which will keep track of
          // it, so that we can get it back later.
          basket: 'todo tokens',
          // Lastly, we should describe this output for the user.
          outputDescription: taskWalletLabels.save.detail
        }],
        options: {
          randomizeOutputs: false,
          ...taskBroadcast
        },
        // Describe the Actions that your app facilitates, in the present
        // tense, for the user's future reference.
        description: taskWalletLabels.save.action
      }))

      const savedId = submittedTask(newToDoToken)
      if (!savedId) {
        setCreateOpen(false)
        setCreateLoading(false)
        setUnconfirmed('save')
        return
      }
      rememberTaskReview(null)
      const newTask: Task = {
        task: createTask,
        sats: Number(createAmount),
        outpoint: `${savedId}.0`,
        lockingScript: bitcoinOutputScript.toHex(),
        beef: newToDoToken.tx
      }

      // Add the new task to the beginning of the current list (newest first)
      setTasks([newTask, ...tasks])
      if (createIsP0) {
        cacheP0Task(newTask)
        ;(window as any).ReactNativeWebView?.postMessage(
          JSON.stringify({ type: 'P0_QA_MARKER', id: 'todo-task-ready', task: newTask.task, sats: newTask.sats })
        )
      }

      setCreateLoading(false)
      // Now, we just let the user know the good news! Their token has been
      // created, and added to the list.
      toast.dark('Task successfully created!')

      taskDraft.current = ''
      if (taskInput.current) taskInput.current.value = ''
      setCreateAmount(DEFAULT_CREATE_AMOUNT)
      setCreateIsP0(false)
      setCreateOpen(false)
    } catch (e) {
      if (attempt.stopped) return
      if (TERRA_QA && !dispatched.current && e instanceof TerraWalletRequired) {
        setNotice(e.message)
        setCreateLoading(false)
        return
      }
      if (dispatched.current) {
        setCreateOpen(false)
        setHint(taskReviewHint(e))
        setUnconfirmed('save')
      } else {
        setNotice('Task not saved. No payment was made.')
      }
      setCreateLoading(false)
    } finally {
      if (reviewing.current === attempt) {
        dispatched.current = null
        reviewing.current = null
      }
    }
  }

  // Redeems the ToDo token, marking the selected task as completed.
  const handleCompleteSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault()
    if (completeLoading || unconfirmed !== null || reviewing.current || reading.current) return
    const attempt = startTaskAttempt()
    let reference: string | undefined
    let signingRequested = false
    try {
      setNotice('')
      reviewing.current = attempt
      setCompleteLoading(true)

      if (selectedTask === null) {
        throw new Error('selectedTask does not exist')
      }
      const completionWasRequestedByP0 = completeIsP0

      if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
      if (!beginTaskReview('completion')) return
      const { signableTransaction } = await attempt.waitFor(() => walletClient.createAction({
        description: taskWalletLabels.complete.action,
        // These are inputs, which unlock Bitcoin tokens.
        // The input comes from the previous ToDo token, which we're now
        // completing, redeeming and spending.
        inputBEEF: selectedTask.beef,
        inputs: [{
          // Spending descriptions tell the user why this input was redeemed
          inputDescription: taskWalletLabels.complete.detail,
          // The output we want to redeem is specified here
          outpoint: selectedTask.outpoint,
          // Provide a placeholder length for the unlocking script we will create and add later
          unlockingScriptLength: 73
        }],
        options: {
          ...taskBroadcast,
          randomizeOutputs: false
        }
      }))

      if (signableTransaction === undefined) {
        throw new Error('Failed to create signable transaction')
      }
      reference = signableTransaction.reference
      const partialTx = Transaction.fromBEEF(signableTransaction.tx)

      // Here, we're using the PushDrop library to unlock / redeem the PushDrop
      // token that was previously created. By providing this information,
      // PushDrop can "unlock" and spend the token. When the token gets spent,
      // the user gets their bitcoins back, and the ToDo token is removed from
      // the list.
      const unlocker = new PushDrop(walletClient).unlock(
        // To unlock the token, we need to use the same "todo list" protocolID
        // and keyID as when we created the ToDo token before.
        PROTOCOL_ID,
        KEY_ID,
        'self',
        'all',
        false,
        // the amount of Bitcoins we are expecting to unlock when the puzzle gets solved.
        selectedTask.sats,
        // We also give PushDrop a copy of the locking puzzle ("script") that
        // we want to open, which is helpful in preparing to unlock it.
        LockingScript.fromHex(selectedTask.lockingScript)
      )

      // Get the unlocking script using the PushDrop unlocker
      if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
      const unlockingScript = await attempt.waitFor(() => unlocker.sign(partialTx, 0))

      // Now, we're going to use the unlocking puzzle that PushDrop has prepared
      // for us, so that the user can get their Bitcoins back.
      if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
      signingRequested = true
      const completion = await attempt.waitFor(() => walletClient.signAction({
        reference: signableTransaction.reference,
        options: { ...taskBroadcast },
        spends: {
          0: {
            unlockingScript: unlockingScript.toHex()
          }
        }
      }))
      if (!submittedTask(completion)) {
        setCompleteOpen(false)
        setUnconfirmed('completion')
        return
      }
      rememberTaskReview(null)
      setCompleteOpen(false)

      // Finally, we let the user know about the good news, and that their
      // completed ToDo token has been removed from their list! The satoshis
      // have now been unlocked, and are back in their possession.
      toast.dark('Task completed')

      // Performance optimization: directly remove the completed task from current list
      setTasks(prevTasks => prevTasks.filter(task => task !== selectedTask))
      removeP0CachedTask(selectedTask.task)
      if (completionWasRequestedByP0) {
        ;(window as any).ReactNativeWebView?.postMessage(
          JSON.stringify({
            type: 'P0_QA_MARKER',
            id: 'todo-task-complete',
            task: selectedTask.task,
            sats: selectedTask.sats
          })
        )
      }

      setSelectedTask(null)
      setCompleteIsP0(false)
    } catch (e) {
      if (attempt.stopped) return
      if (TERRA_QA && !dispatched.current && e instanceof TerraWalletRequired) {
        setNotice(e.message)
        setCreateLoading(false)
        return
      }
      if (!dispatched.current) {
        setNotice('Task still open. No payment was made.')
        return
      }
      if (reference !== undefined && !signingRequested) {
        const original = reference
        try {
          if (TERRA_QA) await attempt.waitFor(() => requireTerraWallet(walletClient))
          const result = await attempt.waitFor(() => walletClient.abortAction({ reference: original }))
          if (result.aborted) {
            rememberTaskReview(null)
            setNotice('Task still open. No payment was made.')
            return
          }
        } catch {
          if (attempt.stopped) return
        }
      }
      setCompleteOpen(false)
      setHint(!signingRequested && reference === undefined ? taskReviewHint(e) : null)
      setUnconfirmed('completion')
    } finally {
      if (reviewing.current === attempt) {
        dispatched.current = null
        reviewing.current = null
        setCompleteLoading(false)
      }
    }
  }

  const openCreateModal = (): void => {
    setCreateIsP0(false)
    setCreateOpen(true)
  }

  const closeCreateModal = (): void => {
    if (reviewing.current) stopWaiting()
    setNotice('')
    setCreateIsP0(false)
    setCreateOpen(false)
  }

  // This loads a user's existing ToDo tokens from their token basket
  // whenever the page loads. This populates their ToDo list.
  // A basket is just a way to keep track of different kinds of Bitcoin tokens.
  const loadTasks = async (checkingPayment = false) => {
    if (reading.current || reviewing.current) return
    reading.current = true
    try {
      setTasksLoading(true)
      setTasksLoadIssue(null)
      setCheckedTasks(false)
      setUnreadable(0)

      // We use a function called "listOutputs" to fetch this
      // user's current ToDo tokens from their basket. Tokens are just a way
      // to represent something of value, like a task that needs to be
      // completed.
      // This screen requires an actual wallet read. An offline placeholder
      // cannot establish that the wallet has no tasks.
      const tasksFromBasket = await readRestoringWallet(() => walletClient.listOutputs({
        // The name of the basket where the tokens are kept
        basket: 'todo tokens',
        // Also get the transaction data needed if we complete (spend) the ToDo token
        include: 'entire transactions',
        limit: 1000
      }))
      const basketBeef = readTaskBasketTransactions(tasksFromBasket)
      if (basketBeef === null) {
        setTasks([])
        if (checkingPayment) setCheckedTasks(true)
        return
      }
      const atomicBeefByTxid = new Map<string, number[]>()

      // Now that we have the data (in the tasksFromBasket variable), we will
      // decode and decrypt the tasks we got from the basket. When the tasks
      // were created, they were encrypted so that only this user could read
      // them.
      const result = await readTaskRows(tasksFromBasket.outputs, async (task: WalletOutput): Promise<Task> => {
        const [txid, outputIndexText] = task.outpoint.split('.')
        const outputIndex = Number(outputIndexText)
        if (!Number.isSafeInteger(outputIndex) || outputIndex < 0) {
          throw new Error('Invalid task outpoint')
        }
        let atomicBeef = atomicBeefByTxid.get(txid)
        if (atomicBeef === undefined) {
          atomicBeef = basketBeef.toBinaryAtomic(txid)
          atomicBeefByTxid.set(txid, atomicBeef)
        }
        const tx = Transaction.fromAtomicBEEF(atomicBeef)
        const lockingScript = tx.outputs[outputIndex]?.lockingScript
        if (lockingScript === undefined) {
          throw new Error('Missing transaction output for task')
        }

        const decodedTask = PushDrop.decode(lockingScript)
        const encryptedTask = decodedTask.fields[1]
        const decryptedTaskNumArray =
          await readRestoringWallet(() => walletClient.decrypt({
            ciphertext: encryptedTask,
            protocolID: PROTOCOL_ID,
            keyID: KEY_ID
          }))

        return {
          lockingScript: lockingScript.toHex(),
          outpoint: task.outpoint,
          sats: task.satoshis ?? 0,
          task: Utils.toUTF8(decryptedTaskNumArray.plaintext),
          beef: atomicBeef
        }
      })

      setTasks(result.readable.reverse())
      setUnreadable(result.unreadable)
      // A missing item could be the payment still being checked.
      if (checkingPayment && result.unreadable === 0) setCheckedTasks(true)
    } catch (e) {
      // Any larger errors are also handled. If these steps fail, maybe the
      // user didn't give our app the right permissions, and we couldn't use
      // the "todo list" protocol.

      setTasks([])
      setTasksLoadIssue(taskReadIssue(e))
    } finally {
      reading.current = false
      setTasksLoadAttempted(true)
      setTasksLoading(false)
    }
  }

  // Load tasks when component mounts
  useEffect(() => {
    if (p0BypassInitialLoad) {
      setTasksLoadAttempted(false)
      setTasksLoading(false)
      return
    }
    void loadTasks()
  }, [p0BypassInitialLoad])

  // The rest of this file just contains some UI code.
  // ----------------------------------------------------------------------

  // Opens the completion dialog for the selected task
  const openCompleteModal = (task: Task) => () => {
    setCompleteIsP0(false)
    setSelectedTask(task)
    setCompleteOpen(true)
  }

  const closeCompleteModal = (): void => {
    if (reviewing.current) stopWaiting()
    setNotice('')
    setCompleteIsP0(false)
    setCompleteOpen(false)
  }

  return (
    <>
      <AppBar position='static' sx={{ pt: 'env(safe-area-inset-top, 0px)' }}>
        <Toolbar>
          <Typography variant='h6' component='div' sx={{ flexGrow: 1 }}>
            ToDo
          </Typography>
          <GitHubIconStyle aria-label='View ToDo source on GitHub' onClick={() => window.open('https://github.com/p2ppsr/todo-ts', '_blank')}>
            <GitHubIcon />
          </GitHubIconStyle>
        </Toolbar>
      </AppBar>
      {TERRA_QA && (
        <Alert severity='info'>Terra Testnet QA. Use a Terra wallet to create or complete tasks.</Alert>
      )}
      {unconfirmed !== null && (
        <Alert severity="warning" sx={{ '& .MuiButton-root': { minHeight: 44 } }}>
          {unconfirmed === 'save' ? 'Save not confirmed. ' : 'Completion not confirmed. '}
          {hint === 'funds' && 'Your wallet reported low funds. '}
          {hint === 'denied' && 'Your wallet reported a declined request. '}
          Check your wallet activity and task list before trying again.
          {hint === 'funds' && ' If needed, add funds in your wallet.'}
          <div>
            <Button color="inherit" disabled={tasksLoading} onClick={() => { void loadTasks(true) }}>Check tasks</Button>
            {checkedTasks && (
              <Button color="inherit" onClick={() => {
                rememberTaskReview(null)
                if (unconfirmed !== 'save' || tasks.some(task => task.task === taskDraft.current)) {
                  taskDraft.current = ''
                  setCreateAmount(DEFAULT_CREATE_AMOUNT)
                }
                setHint(null)
                setSelectedTask(null)
                setP0CompleteTask(null)
                setCheckedTasks(false)
                setUnconfirmed(null)
              }}>I checked wallet activity</Button>
            )}
          </div>
        </Alert>
      )}
      {tasks.length >= 1 && !tasksLoading && unconfirmed === null && (
        <AddMoreFab color='primary' aria-label='Add task' disabled={unconfirmed !== null} onClick={openCreateModal}>
          <AddIcon />
        </AddMoreFab>
      )}

      {tasksLoading
        ? (
          <div role="status">
            <LoadingBar />
            <Typography align="center">Loading tasks from your wallet…</Typography>
          </div>
        )
        : (
          <>
            {tasksLoadIssue !== null && (
              <Alert
                severity={tasksLoadIssue === 'unavailable' ? 'error' : 'info'}
                sx={{ '& .MuiAlert-message': { minWidth: 0 }, flexWrap: 'wrap', '& .MuiAlert-action': { marginLeft: 0, paddingTop: 1 } }}
                action={<Button color='inherit' sx={{ minHeight: 44 }} onClick={() => { void loadTasks() }}>
                  {tasksLoadIssue === 'access-denied' ? 'Ask again' : tasksLoadIssue === 'interrupted' || tasksLoadIssue === 'signed-out' ? 'Load tasks' : 'Retry'}
                </Button>}
              >
                {tasksLoadIssue === 'access-denied'
                  ? 'ToDo needs wallet access to show your tasks.'
                  : tasksLoadIssue === 'signed-out'
                    ? 'Set up or sign in to your wallet, then return here and choose Load tasks.'
                  : tasksLoadIssue === 'paused'
                    ? `ToDo is paused on this device. Resume it in ${embedded ? 'Apps & Permissions' : 'Manage App'}, then try again.`
                    : tasksLoadIssue === 'opening'
                      ? 'Your wallet is still opening. Try again in a moment.'
                      : tasksLoadIssue === 'interrupted'
                        ? 'Your task list didn’t finish loading.'
                        : 'Could not load your tasks. Open your wallet and sign in if needed. Check that ToDo is enabled, then choose Retry.'}
              </Alert>
            )}
            {unreadable > 0 && (
              <Alert severity="warning" action={unconfirmed === null
                ? <Button color="inherit" onClick={() => { void loadTasks() }}>Check again</Button>
                : undefined}>
                {unreadable === 1 ? 'One task couldn’t be opened.' : `${unreadable} tasks couldn’t be opened.`} Check that you’re using the right wallet profile.
              </Alert>
            )}
            <List>
              {unconfirmed === null && tasksLoadIssue === null && unreadable === 0 && tasks.length === 0 && (
                <NoItems container direction='column' justifyContent='center' alignItems='center'>
                  <Grid item justifyContent="center" alignItems="center">
                    <Typography variant='h4'>No ToDo Items</Typography>
                  </Grid>
                  <Grid item justifyContent="center" alignItems="center" sx={{ paddingTop: '2.5em', marginBottom: '1em' }}>
                    <Button sx={{ minHeight: 44 }} variant='contained' startIcon={<AddIcon />} onClick={openCreateModal}>
                      Add task
                    </Button>
                  </Grid>
                </NoItems>
              )}
              {tasks.map((task) => (
                <ListItem
                  key={task.outpoint}
                  button
                  disabled={unconfirmed !== null}
                  onClick={openCompleteModal(task)}
                  aria-label={`Complete ${task.task}`}
                >
                  <ListItemIcon><CheckBoxOutlineBlankIcon aria-hidden /></ListItemIcon>
                  <ListItemText primary={task.task} sx={{ overflowWrap: 'anywhere' }} />
                </ListItem>
              ))}
            </List>
          </>
        )
      }

      <TaskDialog open={createOpen} onClose={closeCreateModal}>
        <form onSubmit={handleCreateSubmit}>
          <DialogTitle>Create a Task</DialogTitle>
          <DialogContent>
            <DialogContentText paragraph>
              Your wallet sets aside {createAmount.toLocaleString()} {createAmount === 1 ? 'sat' : 'sats'} for this private task. Fees may apply.
            </DialogContentText>
            <Typography component='label' htmlFor='task-description'>Task to complete</Typography>
            <TextField sx={{ mt: 1 }}
              multiline rows={3} fullWidth autoFocus
              id='task-description'
              inputProps={{ 'data-testid': 'p0-todo-task-input', readOnly: createLoading }}
              inputRef={taskInput}
              onChange={(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                taskDraft.current = event.target.value
                setNotice('')
              }}
              defaultValue={taskDraft.current}
            />
            <details open={createIsP0 ? true : undefined}>
              <summary>Wallet details</summary>
              <Typography component='label' htmlFor='task-amount'>Amount to set aside (sats)</Typography>
              <TextField
                fullWidth
                sx={{ mt: 1 }}
                type='number'
                id='task-amount'
                inputProps={{ min: 1, 'data-testid': 'p0-todo-amount-input', readOnly: createLoading }}
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  setCreateAmount(Number(event.target.value))
                  setNotice('')
                }}
                value={createAmount}
              />
            </details>
            {notice && <Typography role='status' tabIndex={-1} ref={feedback} sx={{ mt: 1 }}>{notice}</Typography>}
          </DialogContent>
          {createLoading
            ? waiting
            : (
              <DialogActions>
                <Button data-testid='p0-todo-create-cancel' onClick={closeCreateModal}>Cancel</Button>
                <Button data-testid='p0-todo-create-submit' type='submit' variant='contained'>Save task</Button>
              </DialogActions>
            )
          }
        </form>
      </TaskDialog>

      <TaskDialog open={completeOpen} onClose={closeCompleteModal}>
        <form onSubmit={handleCompleteSubmit}>
          <DialogTitle data-testid='p0-todo-complete-title'>Complete &quot;{selectedTask?.task}&quot;?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              Your deposit covers the fee first. Your wallet returns any remainder. Check any extra cost before you approve.
            </DialogContentText>
            {notice && <Typography role='status' tabIndex={-1} ref={feedback} sx={{ mt: 1 }}>{notice}</Typography>}
          </DialogContent>
          {completeLoading
            ? waiting
            : (
              <DialogActions>
                <Button onClick={closeCompleteModal}>Cancel</Button>
                <Button data-testid='p0-todo-complete-submit' type='submit' variant='contained'>Complete Task</Button>
              </DialogActions>
            )
          }
        </form>
      </TaskDialog>
    </>
  )
}

export default App
