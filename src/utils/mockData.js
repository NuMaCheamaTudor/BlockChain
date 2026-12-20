import { parseEther, parseUnits } from 'ethers'

const OWNER_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const OWNER_2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'
const OWNER_3 = '0x90F79bf6EB2c4f870365E785982E1f101E93b906'
const OWNER_4 = '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65'
const RECIPIENT = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc'

export const MOCK_DEPLOYMENT = {
  chainId: '31337',
  entryPoint: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
  factory: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
  demoToken: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  fromBlock: '1',
}

export const MOCK_WALLETS = [
  {
    address: '0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9',
    verified: true,
    reason: null,
    owners: [OWNER_1, OWNER_2, OWNER_3],
    threshold: 2,
    entryPoint: MOCK_DEPLOYMENT.entryPoint,
    nonce: 3n,
    creator: OWNER_1,
  },
  {
    address: '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0',
    verified: true,
    reason: null,
    owners: [OWNER_1, OWNER_2, OWNER_3, OWNER_4],
    threshold: 3,
    entryPoint: MOCK_DEPLOYMENT.entryPoint,
    nonce: 1n,
    creator: OWNER_2,
  },
]

export const MOCK_SESSION = {
  address: OWNER_1,
  chainId: 31337n,
  accounts: [OWNER_1, OWNER_2],
  provider: null,
  signer: null,
}

export const MOCK_EOA_BALANCE = parseEther('99.42')

export const MOCK_WALLET_BALANCES = {
  eth: parseEther('2.5'),
  token: parseUnits('1250', 18),
  deposit: parseEther('0.15'),
}

export const MOCK_EVENTS = [
  {
    id: '31337:0xaa11:0',
    chainId: '31337',
    txHash: '0xaa118b7e34a8d04a8e41c7844028d18fe2cb6b779b13a40a9c3f1d0081c4aa11',
    logIndex: 0,
    blockNumber: 18,
    emitter: MOCK_DEPLOYMENT.entryPoint,
    kind: 'UserOperationEvent',
    tone: 'pink',
    summary: 'UserOp succeeded (nonce 2)',
    detail: 'Gas cost 0.000211 ETH (176039 gas) · 0xb3612421…28f84',
  },
  {
    id: '31337:0xaa11:1',
    chainId: '31337',
    txHash: '0xaa118b7e34a8d04a8e41c7844028d18fe2cb6b779b13a40a9c3f1d0081c4aa11',
    logIndex: 1,
    blockNumber: 18,
    emitter: MOCK_WALLETS[0].address,
    kind: 'Executed',
    tone: 'pink',
    summary: 'Sent 150 TKN',
    detail: `To ${RECIPIENT.slice(0, 6)}…${RECIPIENT.slice(-4)}`,
  },
  {
    id: '31337:0xbb22:0',
    chainId: '31337',
    txHash: '0xbb2291f0c812aa44b239100e4f28ab91bc8e042f12aa9008123c4de982b1bb22',
    logIndex: 0,
    blockNumber: 14,
    emitter: MOCK_DEPLOYMENT.demoToken,
    kind: 'Transfer',
    tone: 'blue',
    summary: '+1400 TKN received',
    detail: `From ${OWNER_1.slice(0, 6)}…${OWNER_1.slice(-4)}`,
  },
  {
    id: '31337:0xcc33:0',
    chainId: '31337',
    txHash: '0xcc3378123abc9801de14a0921f9c230088ab5401ff2093a1b771882a10f9cc33',
    logIndex: 0,
    blockNumber: 9,
    emitter: MOCK_DEPLOYMENT.entryPoint,
    kind: 'Deposited',
    tone: 'purple',
    summary: 'EntryPoint deposit updated',
    detail: 'Total deposit 0.15 ETH',
  },
  {
    id: '31337:0xdd44:0',
    chainId: '31337',
    txHash: '0xdd44019a72ff300192abc492180ef23110bc8821dd1029ff812031ac2384dd44',
    logIndex: 0,
    blockNumber: 7,
    emitter: MOCK_WALLETS[0].address,
    kind: 'Received',
    tone: 'blue',
    summary: '+2.5 ETH received',
    detail: `From ${OWNER_1.slice(0, 6)}…${OWNER_1.slice(-4)}`,
  },
  {
    id: '31337:0xee55:0',
    chainId: '31337',
    txHash: '0xee55391c2208aa710922bb3410ef992018ab4491cc728301ff4920aa18c0ee55',
    logIndex: 0,
    blockNumber: 4,
    emitter: MOCK_DEPLOYMENT.factory,
    kind: 'AccountCreated',
    tone: 'purple',
    summary: 'Wallet created (threshold 2)',
    detail: `Creator ${OWNER_1.slice(0, 6)}…${OWNER_1.slice(-4)}`,
  },
]

export function getMockProposalScenario(scenario = 'ready') {
  const quoteOffer = {
    estimate: {
      callGasLimit: 16323n,
      verificationGasLimit: 49783n,
      preVerificationGas: 49104n,
    },
    recommended: {
      callGasLimit: 100000n,
      verificationGasLimit: 200000n,
      preVerificationGas: 100000n,
    },
    limits: {
      callGasLimit: 100000n,
      verificationGasLimit: 200000n,
      preVerificationGas: 100000n,
    },
    fees: {
      maxFeePerGas: 1319760130n,
      maxPriorityFeePerGas: 1000000000n,
    },
    estimatedCost: 152049564577300n,
    maxCost: 527904052000000n,
    deposit: MOCK_WALLET_BALANCES.deposit,
  }

  const signaturesReady = [
    { signer: OWNER_2, signature: '0x' + '25'.repeat(65) },
    { signer: OWNER_1, signature: '0x' + '1f'.repeat(65) },
  ]
  const signaturesPartial = [{ signer: OWNER_1, signature: '0x' + '1f'.repeat(65) }]

  const proposal = {
    schemaVersion: 1,
    chainId: '31337',
    entryPoint: MOCK_DEPLOYMENT.entryPoint,
    userOperation: {
      sender: MOCK_WALLETS[0].address,
      nonce: '0x3',
      callData: '0xb61d27f6',
      callGasLimit: '0x186a0',
      verificationGasLimit: '0x30d40',
      preVerificationGas: '0x186a0',
      maxFeePerGas: '0x4ea9c282',
      maxPriorityFeePerGas: '0x3b9aca00',
    },
    userOpHash: '0xb3612421a4554aedf51be1dad4b01a44e35b43029991b0babbdd2a71b9c28f84',
    signatures: scenario === 'partial' ? signaturesPartial : signaturesReady,
  }

  const view = {
    transfer: {
      asset: scenario === 'failed' ? 'TKN' : 'ETH',
      recipient: RECIPIENT,
      amount: scenario === 'failed' ? parseUnits('250', 18) : parseEther('0.25'),
    },
    owners: MOCK_WALLETS[0].owners,
    threshold: 2,
    maxCost: quoteOffer.maxCost,
    deposit: MOCK_WALLET_BALANCES.deposit,
  }

  let phase = 'idle'
  let receiptResult = null
  if (scenario === 'success') {
    phase = 'success'
    receiptResult = {
      status: 'success',
      hash: proposal.userOpHash,
      txHash: '0x9932c144a01f92b3001e840219ab73018ef100239910ac481203bf771102a811',
      actualGasCost: 211978741115565n,
      actualGasUsed: 176039n,
      reason: null,
    }
  } else if (scenario === 'failed') {
    phase = 'failed'
    receiptResult = {
      status: 'failed',
      hash: proposal.userOpHash,
      txHash: '0x7102f811c012ab4488091234ff12aa90018273bcde918200192837465501cc90',
      actualGasCost: 198420100540000n,
      actualGasUsed: 164780n,
      reason: 'TransferFailed()',
    }
  }

  return { quoteOffer, proposal, view, phase, receiptResult }
}
