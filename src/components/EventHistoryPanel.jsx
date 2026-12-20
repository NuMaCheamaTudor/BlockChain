import React, { useRef, useState } from 'react'
import { formatTokenAmount, shortAddr, shortHash } from '../utils/EthersUtils.js'
import { archiveReceipt, loadArchivedReceipt } from '../utils/receiptArchive.js'
import { IconActivity } from './Icons.jsx'

const TONE_TO_PILL = {
  pink: 'pill pill-pink',
  purple: 'pill pill-purple',
  blue: 'pill pill-blue',
  error: 'pill pill-danger',
}

export default function EventHistoryPanel({
  ctx,
  events,
  loading,
  observerMeta,
  onRefresh,
}) {
  const ready = Boolean(ctx?.provider && ctx?.deployment && ctx?.wallet)
  const [cidInput, setCidInput] = useState('')
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveResult, setArchiveResult] = useState(null)
  const [archiveError, setArchiveError] = useState(null)
  const archiveSection = useRef(null)

  async function runArchive(read) {
    setArchiveBusy(true)
    setArchiveError(null)
    setArchiveResult(null)
    try {
      const result = await read()
      setCidInput(result.cid)
      setArchiveResult(result)
    } catch (error) {
      setArchiveError(error.message)
    } finally {
      setArchiveBusy(false)
      archiveSection.current?.scrollIntoView({ block: 'nearest' })
    }
  }

  return (
    <div className="stack">
      <section className="surface" ref={archiveSection}>
        <h2 className="surface-title">IPFS receipt archive</h2>
        <p className="surface-sub">Archive public receipt fields from a mined operation below. Retrieve a receipt by its CID.</p>
        <form className="stack" onSubmit={(event) => {
          event.preventDefault()
          const cid = cidInput.trim()
          runArchive(async () => ({ cid, receipt: await loadArchivedReceipt(cid) }))
        }}>
          <label className="field-label" htmlFor="archive-cid">Receipt CID</label>
          <div className="row">
            <input id="archive-cid" className="input input-mono" value={cidInput} maxLength={70}
              onChange={(event) => setCidInput(event.target.value)} />
            <button type="submit" className="btn btn-sm" disabled={archiveBusy || !cidInput.trim()}>Retrieve receipt</button>
          </div>
        </form>
        <div aria-live="polite">
          {archiveBusy && <p className="dim">Contacting local Kubo…</p>}
          {archiveError && <p className="banner banner-danger">{archiveError}</p>}
          {archiveResult && (
            <div className="kv-list">
              <div className="kv-item"><span className="kv-key">Verified CID</span><span className="kv-val">{archiveResult.cid}</span></div>
              <div className="kv-item"><span className="kv-key">Operation</span><span className="kv-val">{archiveResult.receipt.userOpHash}</span></div>
              <div className="kv-item"><span className="kv-key">Bundle transaction</span><span className="kv-val">{archiveResult.receipt.transactionHash}</span></div>
              <div className="kv-item">
                <span className="kv-key">Mined result</span>
                <span className="kv-val">
                  {archiveResult.receipt.success ? 'Succeeded' : 'Execution reverted'} · nonce {archiveResult.receipt.nonce}
                  {' · '}{formatTokenAmount(archiveResult.receipt.actualGasCost, 18)} ETH gas
                </span>
              </div>
            </div>
          )}
        </div>
      </section>
      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-blue">
              <IconActivity size={14} />
            </span>
            <div>
              <h2 className="surface-title">On-Chain Activity &amp; Live Observer</h2>
              <p className="surface-sub">
                Queried from deployment <span className="mono">fromBlock</span> ({ctx?.deployment?.fromBlock ?? '0'}) and deduplicated by{' '}
                <span className="mono">(chainId, txHash, logIndex)</span>. Local draft proposals are never mixed into this ledger.
              </p>
            </div>
          </div>

          <div className="row">
            <span className={observerMeta.active ? 'pill pill-blue' : 'pill'}>
              <span className={`dot ${observerMeta.active ? 'dot-blue' : ''}`} />
              {observerMeta.active
                ? `Observer Live${observerMeta.lastEvent ? ` · ${observerMeta.lastEvent}` : ''}`
                : 'Observer Idle'}
            </span>
            <span className="pill">{events.length} events</span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!ready || loading}
              onClick={onRefresh}
            >
              {loading ? 'Querying…' : 'Refresh'}
            </button>
          </div>
        </div>

        {!ready ? (
          <p className="muted">Connect MetaMask and select a verified Smart Wallet to observe on-chain logs.</p>
        ) : events.length === 0 ? (
          <p className="muted">
            No on-chain events recorded yet for <span className="mono">{shortAddr(ctx.wallet)}</span>.
          </p>
        ) : (
          <div className="stack">
            {events.map((ev) => (
              <div key={ev.id} className="list-item">
                <div className="stack" style={{ gap: '4px' }}>
                  <div className="row">
                    <span className={TONE_TO_PILL[ev.tone] || 'pill'}>{ev.kind}</span>
                    <strong>{ev.summary}</strong>
                  </div>
                  <span className="dim">
                    {ev.detail} · Emitter {shortAddr(ev.emitter)}
                  </span>
                </div>

                <div className="row">
                  <span className="pill pill-mono">Block #{ev.blockNumber}</span>
                  <span className="pill pill-mono" title={ev.txHash}>
                    tx {shortHash(ev.txHash)} #{ev.logIndex}
                  </span>
                  {ev.kind === 'UserOperationEvent' && (
                    <button type="button" className="btn btn-sm" disabled={archiveBusy}
                      onClick={() => runArchive(() => archiveReceipt(ev.txHash, ev.userOpHash))}>
                      Archive receipt
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
