import React, { useState } from 'react'
import {
  depositEntryPoint,
  formatTokenAmount,
  fundWalletEth,
  fundWalletToken,
  mapError,
  parseTokenAmount,
  shortHash,
} from '../utils/EthersUtils.js'
import { IconChevronRight, IconCoins, IconFlame, IconWallets } from './Icons.jsx'
import UsdEstimate from './UsdEstimate.jsx'

export default function BalancesFundingPanel({
  ctx,
  eoaBalance,
  walletBalances,
  ethUsd,
  tokenSymbol = 'TKN',
  tokenDecimals = 18,
  refreshing,
  onRefresh,
  onNavigateTab,
}) {
  const [ethAmount, setEthAmount] = useState('0.05')
  const [tknAmount, setTknAmount] = useState('10')
  const [depositAmount, setDepositAmount] = useState('0.02')
  const [busyKind, setBusyKind] = useState(null)
  const [txNotice, setTxNotice] = useState(null)
  const [txError, setTxError] = useState(null)

  const ready = Boolean(ctx?.provider && ctx?.deployment && ctx?.wallet)

  const runFunding = async (kind, rawValue, decimals, fn, label) => {
    setTxError(null)
    setTxNotice(null)
    try {
      const units = parseTokenAmount(rawValue, decimals)
      setBusyKind(kind)
      setTxNotice({ tone: 'purple', title: 'Waiting for MetaMask…', text: `Confirm ${label} in MetaMask.` })
      const receipt = await fn(ctx, units)
      setTxNotice({
        tone: 'blue',
        title: `${label} confirmed`,
        text: `Mined in block #${receipt.blockNumber} · tx ${shortHash(receipt.hash)}`,
      })
      await onRefresh()
    } catch (err) {
      setTxError(mapError(err))
      setTxNotice(null)
    } finally {
      setBusyKind(null)
    }
  }

  return (
    <div className="stack" style={{ gap: '18px' }}>
      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-pink">
              <IconCoins size={14} />
            </span>
            <div>
              <h2 className="surface-title">Balances &amp; Gas Reserve</h2>
              <p className="surface-sub">
                All amounts are handled strictly as <span className="mono">bigint</span> base units. EntryPoint gas deposit is separate from wallet ETH.
              </p>
            </div>
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRefresh}
              disabled={!ready || refreshing}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
            {ready && onNavigateTab && (
              <button
                type="button"
                className="circle-arrow"
                title="Create Proposal"
                onClick={() => onNavigateTab('proposals')}
              >
                <IconChevronRight size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="metric-grid">
          <div className="metric-pill-card">
            <div className="metric-label">
              <span className="metric-label-left">
                <span className="icon-badge">
                  <IconWallets size={12} />
                </span>
                Connected EOA
              </span>
              <span className="pill">ETH</span>
            </div>
            <div className="metric-value">
              {eoaBalance !== null && eoaBalance !== undefined
                ? `${formatTokenAmount(eoaBalance, 18)} ETH`
                : '—'}
            </div>
            <div className="metric-sub">
              {eoaBalance !== null && eoaBalance !== undefined ? `${eoaBalance.toString()} wei` : 'Not connected'}
            </div>
            <UsdEstimate value={eoaBalance} quote={ethUsd} />
          </div>

          <div className="metric-pill-card">
            <div className="metric-label">
              <span className="metric-label-left">
                <span className="icon-badge icon-badge-pink">
                  <IconCoins size={12} />
                </span>
                Smart Wallet ETH
              </span>
              <span className="pill pill-pink">Asset</span>
            </div>
            <div className="metric-value">
              {walletBalances ? `${formatTokenAmount(walletBalances.eth, 18)} ETH` : '—'}
            </div>
            <div className="metric-sub">
              {walletBalances ? `${walletBalances.eth.toString()} wei` : 'Select a wallet'}
            </div>
            <UsdEstimate value={walletBalances?.eth} quote={ethUsd} />
          </div>

          <div className="metric-pill-card">
            <div className="metric-label">
              <span className="metric-label-left">
                <span className="icon-badge icon-badge-blue">
                  <IconCoins size={12} />
                </span>
                Smart Wallet {tokenSymbol}
              </span>
              <span className="pill pill-blue">ERC-20</span>
            </div>
            <div className="metric-value">
              {walletBalances
                ? `${formatTokenAmount(walletBalances.token, tokenDecimals)} ${tokenSymbol}`
                : '—'}
            </div>
            <div className="metric-sub">
              {walletBalances ? `${walletBalances.token.toString()} units` : 'Select a wallet'}
            </div>
          </div>

          <div className="metric-pill-card">
            <div className="metric-label">
              <span className="metric-label-left">
                <span className="icon-badge icon-badge-purple">
                  <IconFlame size={12} />
                </span>
                EntryPoint Deposit
              </span>
              <span className="pill pill-purple">Gas</span>
            </div>
            <div className="metric-value">
              {walletBalances ? `${formatTokenAmount(walletBalances.deposit, 18)} ETH` : '—'}
            </div>
            <div className="metric-sub">
              {walletBalances ? `${walletBalances.deposit.toString()} wei` : 'Prefunds UserOps'}
            </div>
            <UsdEstimate value={walletBalances?.deposit} quote={ethUsd} />
          </div>
        </div>
      </section>

      <div className="section-divider">
        <span className="section-line" />
        <span className="section-pill">
          <span className="section-diamond" />
          Fund Assets &amp; Gas Deposit
          <span className="section-diamond" />
        </span>
        <span className="section-line" />
      </div>

      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-purple">
              <IconFlame size={14} />
            </span>
            <div>
              <h3 className="surface-title">Ordinary EOA Funding Transactions</h3>
              <p className="surface-sub">
                Paid by your connected MetaMask account. Balances refresh automatically once mined.
              </p>
            </div>
          </div>
        </div>

        {!ready ? (
          <p className="muted">Connect MetaMask and select a verified Smart Wallet to fund assets or deposit gas.</p>
        ) : (
          <div className="three-col">
            <div className="metric-pill-card">
              <span className="metric-label">Send ETH to Wallet</span>
              <input
                className="input input-mono"
                aria-label="Send ETH to Wallet"
                value={ethAmount}
                onChange={(e) => setEthAmount(e.target.value)}
                placeholder="0.05"
                disabled={Boolean(busyKind)}
              />
              <UsdEstimate value={ethAmount} quote={ethUsd} />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={Boolean(busyKind)}
                onClick={() => runFunding('eth', ethAmount, 18, fundWalletEth, `Send ${ethAmount} ETH`)}
              >
                {busyKind === 'eth' ? 'Waiting…' : 'Fund ETH'}
              </button>
            </div>

            <div className="metric-pill-card">
              <span className="metric-label">Transfer {tokenSymbol} to Wallet</span>
              <input
                className="input input-mono"
                aria-label={`Transfer ${tokenSymbol} to Wallet`}
                value={tknAmount}
                onChange={(e) => setTknAmount(e.target.value)}
                placeholder="10"
                disabled={Boolean(busyKind)}
              />
              <button
                type="button"
                className="btn btn-blue btn-sm"
                disabled={Boolean(busyKind)}
                onClick={() =>
                  runFunding('tkn', tknAmount, tokenDecimals, fundWalletToken, `Transfer ${tknAmount} ${tokenSymbol}`)
                }
              >
                {busyKind === 'tkn' ? 'Waiting…' : `Fund ${tokenSymbol}`}
              </button>
            </div>

            <div className="metric-pill-card">
              <span className="metric-label">EntryPoint depositTo</span>
              <input
                className="input input-mono"
                aria-label="EntryPoint depositTo"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder="0.02"
                disabled={Boolean(busyKind)}
              />
              <button
                type="button"
                className="btn btn-purple btn-sm"
                disabled={Boolean(busyKind)}
                onClick={() =>
                  runFunding('deposit', depositAmount, 18, depositEntryPoint, `Deposit ${depositAmount} ETH gas`)
                }
              >
                {busyKind === 'deposit' ? 'Waiting…' : 'Deposit Gas'}
              </button>
            </div>
          </div>
        )}

        {txNotice && (
          <div className={`banner banner-${txNotice.tone}`}>
            <div>
              <div className="banner-title">{txNotice.title}</div>
              <div className="banner-text">{txNotice.text}</div>
            </div>
          </div>
        )}

        {txError && (
          <div className="banner banner-danger">
            <div>
              <div className="banner-title">{txError.title}</div>
              <div className="banner-text">
                {txError.message} {txError.action}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
