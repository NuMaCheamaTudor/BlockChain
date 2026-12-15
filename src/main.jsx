import React from 'react'
import { createRoot } from 'react-dom/client'
import { Interface } from 'ethers'
import account from './contracts/abi/IMultiSigAccount.json'

const execute = new Interface(account).getFunction('execute')

function App() {
  return (
    <main style={{ font: '1.1rem/1.6 system-ui', margin: '12vh auto', maxWidth: '40rem', padding: '1.5rem' }}>
      <small>LOCAL DEVELOPMENT · PHASE 0</small>
      <h1>Multisig wallet</h1>
      <p>Account interface loaded. Wallet connection and transfers are deferred to integration.</p>
      <code>{execute.format()} · {execute.selector}</code>
    </main>
  )
}

createRoot(document.getElementById('root')).render(<App />)
