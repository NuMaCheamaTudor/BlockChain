import React, { useState } from 'react'
import {
  MAX_OWNERS,
  MIN_THRESHOLD,
  createWallet,
  inspectWallet,
  mapError,
  shortAddr,
  shortHash,
  validateWalletPolicy,
} from '../utils/EthersUtils.js'
import { IconChevronRight, IconShield, IconWallets } from './Icons.jsx'

export default function WalletPanel({
  ctx,
  session,
  isFixture,
  discoveredWallets,
  selectedWallet,
  loadingWallets,
  onRefreshWallets,
  onSelectWallet,
  onWalletCreated,
  onNavigateTab,
}) {
  const [ownerInputs, setOwnerInputs] = useState(['', '', ''])
  const [thresholdInput, setThresholdInput] = useState('2')
  const [creating, setCreating] = useState(false)
  const [createStatus, setCreateStatus] = useState(null)
  const [createError, setCreateError] = useState(null)

  const [lookupInput, setLookupInput] = useState('')
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupResult, setLookupResult] = useState(null)
  const [lookupError, setLookupError] = useState(null)

  const canWrite = Boolean(ctx?.provider && ctx?.deployment && session)

  const updateOwner = (idx, value) => {
    setOwnerInputs((prev) => prev.map((item, i) => (i === idx ? value : item)))
    setCreateError(null)
  }

  const addOwnerField = () => {
    if (ownerInputs.length >= MAX_OWNERS) return
    setOwnerInputs((prev) => [...prev, ''])
  }

  const removeOwnerField = (idx) => {
    if (ownerInputs.length <= MIN_THRESHOLD) return
    setOwnerInputs((prev) => prev.filter((_, i) => i !== idx))
  }

  const fillConnectedEoa = () => {
    if (!session?.address) return
    setOwnerInputs((prev) => {
      if (prev.some((x) => x.trim().toLowerCase() === session.address.toLowerCase())) return prev
      const emptyIdx = prev.findIndex((x) => !x.trim())
      if (emptyIdx !== -1) {
        return prev.map((item, i) => (i === emptyIdx ? session.address : item))
      }
      if (prev.length < MAX_OWNERS) return [...prev, session.address]
      return prev
    })
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    setCreateError(null)
    setCreateStatus(null)
    try {
      const policy = validateWalletPolicy(ownerInputs, thresholdInput)
      setCreating(true)
      setCreateStatus('Waiting for MetaMask approval & AccountCreated receipt…')
      const created = await createWallet(ctx, policy.owners, policy.threshold)
      setCreateStatus(
        `Created ${shortAddr(created.address)} (${created.threshold}-of-${created.owners.length}) in tx ${shortHash(created.txHash)}.`
      )
      await onWalletCreated(created)
    } catch (err) {
      setCreateError(mapError(err))
      setCreateStatus(null)
    } finally {
      setCreating(false)
    }
  }

  const handleLookup = async (e) => {
    e.preventDefault()
    setLookupError(null)
    setLookupResult(null)
    if (!canWrite) return
    try {
      setLookupLoading(true)
      const info = await inspectWallet(ctx, lookupInput.trim())
      setLookupResult(info)
    } catch (err) {
      setLookupError(mapError(err))
    } finally {
      setLookupLoading(false)
    }
  }

  return (
    <div className="stack" style={{ gap: '18px' }}>
      {/* Active Identity & Selected Smart Wallet */}
      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-pink">
              <IconShield size={14} />
            </span>
            <div>
              <h2 className="surface-title">Active Identity &amp; Smart Wallet</h2>
              <p className="surface-sub">
                Your MetaMask EOA is strictly separate from the ERC-4337 Smart Wallet. Creator has no implicit spend rights.
              </p>
            </div>
          </div>

          <div className="row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={onRefreshWallets}
              disabled={!canWrite || loadingWallets}
            >
              {loadingWallets ? 'Syncing…' : 'Refresh'}
            </button>
            {selectedWallet && onNavigateTab && (
              <button
                type="button"
                className="circle-arrow"
                title="Open Balances"
                onClick={() => onNavigateTab('balances')}
              >
                <IconChevronRight size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="kv-list">
          <div className="kv-item">
            <span className="kv-key">Connected EOA (Signer)</span>
            <span className="kv-val">{session?.address ?? 'Not connected'}</span>
          </div>
          <div className="kv-item">
            <span className="kv-key">Selected Smart Wallet</span>
            <span className="kv-val">{selectedWallet?.address ?? 'None selected'}</span>
          </div>
          <div className="kv-item">
            <span className="kv-key">Policy &amp; Nonce (Key 0)</span>
            <span className="kv-val">
              {selectedWallet
                ? `${selectedWallet.threshold}-of-${selectedWallet.owners.length} · nonce ${selectedWallet.nonce.toString()}`
                : '—'}
            </span>
          </div>
          <div className="kv-item">
            <span className="kv-key">Creator / EntryPoint</span>
            <span className="kv-val">
              {selectedWallet
                ? `${selectedWallet.creator ? shortAddr(selectedWallet.creator) : '—'} · EP ${shortAddr(selectedWallet.entryPoint)}`
                : '—'}
            </span>
          </div>
        </div>

        {selectedWallet && (
          <div className="row">
            <span className="dim">Owners:</span>
            {selectedWallet.owners.map((o) => {
              const isMe = session?.address && o.toLowerCase() === session.address.toLowerCase()
              return (
                <span key={o} className={isMe ? 'pill pill-pink pill-mono' : 'pill pill-mono'} title={o}>
                  <span className={`dot ${isMe ? 'dot-pink' : ''}`} />
                  {shortAddr(o)} {isMe ? '(you)' : ''}
                </span>
              )
            })}
          </div>
        )}
      </section>

      <div className="section-divider">
        <span className="section-line" />
        <span className="section-pill">
          <span className="section-diamond" />
          Wallet Discovery &amp; Deployment
          <span className="section-diamond" />
        </span>
        <span className="section-line" />
      </div>

      <div className="two-col">
        {/* Discover & Explicitly Select Wallet */}
        <section className="surface">
          <div className="surface-header">
            <div className="surface-title-group">
              <span className="icon-badge icon-badge-blue">
                <IconWallets size={14} />
              </span>
              <div>
                <h3 className="surface-title">Discovered Wallets</h3>
                <p className="surface-sub">
                  Verified on-chain via getters &amp; EntryPoint (<span className="mono">getAccountsByOwner</span> is untrusted alone).
                </p>
              </div>
            </div>
          </div>

          {!canWrite && discoveredWallets.length === 0 ? (
            <p className="muted">Connect MetaMask on chain 31337 with a valid deployment manifest to discover wallets.</p>
          ) : discoveredWallets.length === 0 ? (
            <p className="muted">No factory wallets list your current EOA yet. Create one on the right or inspect an address below.</p>
          ) : (
            <div className="stack">
              {discoveredWallets.map((w) => {
                const isSelected = selectedWallet?.address === w.address
                return (
                  <div key={w.address} className={`list-item ${isSelected ? 'selected' : ''}`}>
                    <div className="stack" style={{ gap: '4px' }}>
                      <div className="row">
                        <span className="mono" title={w.address}>
                          {shortAddr(w.address)}
                        </span>
                        {w.verified ? (
                          <span className="pill pill-blue">
                            Verified · {w.threshold}-of-{w.owners.length}
                          </span>
                        ) : (
                          <span className="pill pill-danger">Unverified</span>
                        )}
                      </div>
                      <span className="dim">
                        {w.verified
                          ? `Nonce ${w.nonce.toString()}${w.creator ? ` · Creator ${shortAddr(w.creator)}` : ''}`
                          : w.reason}
                      </span>
                    </div>

                    <button
                      type="button"
                      className={isSelected ? 'btn btn-neon btn-sm' : 'btn btn-sm'}
                      disabled={!w.verified || isSelected}
                      onClick={() => onSelectWallet(w)}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          <hr className="divider" />

          <form className="stack" onSubmit={handleLookup}>
            <div className="field">
              <label className="field-label" htmlFor="lookup-wallet">
                Inspect &amp; verify any wallet address
              </label>
              <div className="row">
                <input
                  id="lookup-wallet"
                  className="input input-mono"
                  style={{ flex: 1 }}
                  placeholder="0x…"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  disabled={!canWrite}
                />
                <button
                  type="submit"
                  className="btn btn-purple btn-sm"
                  disabled={!canWrite || lookupLoading || !lookupInput.trim()}
                >
                  {lookupLoading ? 'Checking…' : 'Verify'}
                </button>
              </div>
            </div>

            {lookupError && (
              <div className="banner banner-danger">
                <div>
                  <div className="banner-title">{lookupError.title}</div>
                  <div className="banner-text">{lookupError.message}</div>
                </div>
              </div>
            )}

            {lookupResult && (
              <div className="list-item menu-bloom">
                <div className="stack" style={{ gap: '4px' }}>
                  <div className="row">
                    <span className="mono">{shortAddr(lookupResult.address)}</span>
                    <span className={lookupResult.verified ? 'pill pill-blue' : 'pill pill-danger'}>
                      {lookupResult.verified
                        ? `Verified · ${lookupResult.threshold}-of-${lookupResult.owners.length}`
                        : 'Rejected'}
                    </span>
                  </div>
                  <span className="dim">
                    {lookupResult.verified
                      ? `EntryPoint ${shortAddr(lookupResult.entryPoint)} · Nonce ${lookupResult.nonce.toString()}`
                      : lookupResult.reason}
                  </span>
                </div>
                {lookupResult.verified && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onSelectWallet(lookupResult)}
                  >
                    Select Wallet
                  </button>
                )}
              </div>
            )}
          </form>
        </section>

        {/* Create New Smart Wallet */}
        <section className="surface">
          <div className="surface-header">
            <div className="surface-title-group">
              <span className="icon-badge icon-badge-purple">
                <IconShield size={14} />
              </span>
              <div>
                <h3 className="surface-title">Create Smart Wallet</h3>
                <p className="surface-sub">
                  Deploys via <span className="mono">WalletFactory.createAccount</span> (2 ≤ M ≤ N ≤ 10 unique non-zero owners).
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={fillConnectedEoa}
              disabled={!session?.address}
            >
              + My EOA
            </button>
          </div>

          {isFixture && (
            <div className="banner banner-purple">
              <div>
                <div className="banner-title">Fixture Factory Constraint</div>
                <div className="banner-text">
                  The Phase 0 fixture probe accepts only 2-of-3 wallets and ETH transfers until M1 merges MultiSigAccount.sol.
                </div>
              </div>
            </div>
          )}

          <form className="stack" onSubmit={handleCreate}>
            {ownerInputs.map((val, idx) => (
              <div className="field" key={idx}>
                <div className="field-label">
                  <span>Owner #{idx + 1}</span>
                  {ownerInputs.length > MIN_THRESHOLD && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 10px', fontSize: '0.7rem' }}
                      onClick={() => removeOwnerField(idx)}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <input
                  className="input input-mono"
                  placeholder="0x… (EIP-55 owner address)"
                  value={val}
                  onChange={(e) => updateOwner(idx, e.target.value)}
                  disabled={!canWrite || creating}
                />
              </div>
            ))}

            <div className="row-between">
              <button
                type="button"
                className="btn btn-sm"
                onClick={addOwnerField}
                disabled={!canWrite || creating || ownerInputs.length >= MAX_OWNERS}
              >
                + Add Owner ({ownerInputs.length}/{MAX_OWNERS})
              </button>

              <div className="row">
                <label className="dim" htmlFor="threshold-input">
                  Threshold M:
                </label>
                <input
                  id="threshold-input"
                  className="input input-mono"
                  style={{ width: '78px', textAlign: 'center' }}
                  value={thresholdInput}
                  onChange={(e) => {
                    setThresholdInput(e.target.value)
                    setCreateError(null)
                  }}
                  disabled={!canWrite || creating}
                />
              </div>
            </div>

            {createError && (
              <div className="banner banner-danger">
                <div>
                  <div className="banner-title">{createError.title}</div>
                  <div className="banner-text">
                    {createError.message} {createError.action}
                  </div>
                </div>
              </div>
            )}

            {createStatus && (
              <div className="banner banner-blue">
                <div>
                  <div className="banner-title">Wallet Creation</div>
                  <div className="banner-text">{createStatus}</div>
                </div>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={!canWrite || creating}>
              {creating ? 'Waiting for MetaMask & Receipt…' : 'Deploy Smart Wallet'}
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}
