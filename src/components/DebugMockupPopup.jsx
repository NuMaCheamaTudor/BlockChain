import React, { useState } from 'react'

const SCENARIOS = [
  { id: 'partial', label: '1/2 Signed' },
  { id: 'ready', label: '2/2 Ready' },
  { id: 'success', label: 'Succeeded' },
  { id: 'failed', label: 'Inner Revert' },
]

export default function DebugMockupPopup({
  mockMode,
  mockScenario,
  onEnableMockup,
  onChangeScenario,
  onExitMockup,
}) {
  const [open, setOpen] = useState(false)

  return (
    <div className="debug-corner">
      {open && (
        <div className="debug-popup menu-bloom" role="dialog" aria-label="Debug Mockup Controls">
          <div className="row-between">
            <span className="debug-title">Debug Mockup</span>
            <span className={mockMode ? 'pill pill-pink' : 'pill'} style={{ padding: '2px 9px', fontSize: '0.68rem' }}>
              <span className={`dot ${mockMode ? 'dot-pink' : ''}`} />
              {mockMode ? 'Active' : 'Off'}
            </span>
          </div>

          <p className="dim" style={{ margin: 0, lineHeight: 1.4 }}>
            Populates completed wallets, balances, gas bar chart, signatures and activity logs for UI inspection.
          </p>

          {mockMode && (
            <div className="stack" style={{ gap: '6px' }}>
              <span className="dim">Proposal State Preview:</span>
              <div className="debug-scenarios">
                {SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    className={`segmented-btn ${mockScenario === sc.id ? 'active' : ''}`}
                    style={{ fontSize: '0.72rem', padding: '4px 10px' }}
                    onClick={() => onChangeScenario(sc.id)}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="row-between" style={{ marginTop: '2px' }}>
            {!mockMode ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ width: '100%' }}
                onClick={() => {
                  onEnableMockup()
                }}
              >
                Load Mockup Data
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-neon btn-sm"
                style={{ width: '100%' }}
                onClick={() => {
                  onExitMockup()
                  setOpen(false)
                }}
              >
                Exit Mockup
              </button>
            )}
          </div>
        </div>
      )}

      <div className="debug-trigger-row">
        {mockMode && (
          <button
            type="button"
            className="debug-exit-chip"
            onClick={() => {
              onExitMockup()
              setOpen(false)
            }}
            title="Exit Mockup Mode"
          >
            Exit Mockup
          </button>
        )}
        <button
          type="button"
          className={`debug-pill-btn ${mockMode ? 'active' : ''}`}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          <span className={`dot ${mockMode ? 'dot-pink' : 'dot-purple'}`} />
          <span>Debug</span>
        </button>
      </div>
    </div>
  )
}
