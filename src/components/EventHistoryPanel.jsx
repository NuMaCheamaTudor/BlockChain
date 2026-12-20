import React from 'react'
import { shortAddr, shortHash } from '../utils/EthersUtils.js'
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
  mockMode = false,
}) {
  const ready = Boolean((ctx?.provider && ctx?.deployment && ctx?.wallet) || mockMode)

  return (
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
            disabled={!ready || loading || mockMode}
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
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
