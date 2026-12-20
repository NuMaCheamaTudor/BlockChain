import React from 'react'
import { m2Available } from '../utils/M2Adapter.js'
import { useSlidingIndicator } from '../utils/useSlidingIndicator.js'
import WalletSwitcher from './WalletSwitcher.jsx'
import {
  IconActivity,
  IconCoins,
  IconFixture,
  IconLogo,
  IconProposal,
  IconWallets,
} from './Icons.jsx'

export const NAV_ITEMS = [
  { id: 'wallets', label: 'Wallets', Icon: IconWallets },
  { id: 'balances', label: 'Balances', Icon: IconCoins },
  { id: 'proposals', label: 'Proposals', Icon: IconProposal },
  { id: 'activity', label: 'Activity', Icon: IconActivity },
  { id: 'fixture', label: 'Fixture', Icon: IconFixture },
]

export default function Sidebar({
  activeTab,
  onSelectTab,
  discoveredWallets,
  selectedWallet,
  onSelectWallet,
  deploymentState,
  eventCount,
  m2Override = false,
}) {
  const { containerRef, setItemRef, indicator } = useSlidingIndicator(activeTab, eventCount)
  const m2Lit = m2Override || m2Available

  return (
    <aside className="sidebar" aria-label="Workspace sidebar">
      <div className="sidebar-brand">
        <div className="brand-lockup">
          <IconLogo size={18} />
          <span>Multisig AA</span>
        </div>
      </div>

      <WalletSwitcher
        discoveredWallets={discoveredWallets}
        selectedWallet={selectedWallet}
        onSelectWallet={onSelectWallet}
        onSelectTab={onSelectTab}
      />

      <nav className="sidebar-nav" aria-label="Main sections" ref={containerRef}>
        {indicator.ready && (
          <span
            aria-hidden="true"
            className={`sidebar-glider ${indicator.animate ? 'animate' : ''}`}
            style={{
              height: `${indicator.height}px`,
              transform: `translate3d(0, ${indicator.top}px, 0)`,
            }}
          />
        )}

        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id
          return (
            <button
              key={id}
              ref={setItemRef(id)}
              type="button"
              className={`sidebar-link ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(id)}
            >
              <span className="sidebar-link-main">
                <Icon size={17} />
                <span>{label}</span>
              </span>
              {id === 'activity' && eventCount > 0 && (
                <span
                  className="pill pill-blue"
                  style={{ padding: '1px 8px', fontSize: '0.67rem', position: 'relative', zIndex: 1 }}
                >
                  {eventCount}
                </span>
              )}
              {id === 'fixture' && (
                <span
                  className="dot dot-purple"
                  style={{ position: 'relative', zIndex: 1 }}
                  title="Read-only Phase 0 fixture"
                />
              )}
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="status-cells">
          <div
            className="status-cell"
            title={
              deploymentState.deployment
                ? deploymentState.isFixture
                  ? 'Deployment: Fixture'
                  : 'Deployment: Product'
                : 'Deployment: Not deployed'
            }
          >
            <span className="status-cell-label">Deployment</span>
            <span
              className={`status-bar ${
                deploymentState.deployment
                  ? deploymentState.isFixture
                    ? 'status-bar-purple'
                    : 'status-bar-pink'
                  : 'status-bar-idle'
              }`}
            />
          </div>

          <div
            className="status-cell"
            title={m2Lit ? 'M2 Client: Ready' : 'M2 Client: Waiting'}
          >
            <span className="status-cell-label">M2 Client</span>
            <span
              className={`status-bar ${m2Lit ? 'status-bar-blue' : 'status-bar-idle'}`}
            />
          </div>
        </div>
      </div>
    </aside>
  )
}
