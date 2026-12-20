import React from 'react'
import { useSlidingIndicator } from '../utils/useSlidingIndicator.js'
import WalletSwitcher from './WalletSwitcher.jsx'
import {
  IconActivity,
  IconCoins,
  IconLogo,
  IconProposal,
  IconWallets,
} from './Icons.jsx'

export const NAV_ITEMS = [
  { id: 'wallets', label: 'Wallets', Icon: IconWallets },
  { id: 'balances', label: 'Balances', Icon: IconCoins },
  { id: 'proposals', label: 'Proposals', Icon: IconProposal },
  { id: 'activity', label: 'Activity', Icon: IconActivity },
]

export default function Sidebar({
  activeTab,
  onSelectTab,
  discoveredWallets,
  selectedWallet,
  onSelectWallet,
  deploymentState,
  eventCount,
}) {
  const { containerRef, setItemRef, indicator } = useSlidingIndicator(activeTab, eventCount)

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
            </button>
          )
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="status-cell">
          <span className="status-cell-label">
            {deploymentState.deployment ? 'Local deployment configured' : 'Local deployment missing'}
          </span>
        </div>
      </div>
    </aside>
  )
}
