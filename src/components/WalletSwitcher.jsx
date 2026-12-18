import React, { useEffect, useRef, useState } from 'react'
import { shortAddr } from '../utils/EthersUtils.js'
import { IconChevronDown } from './Icons.jsx'

export default function WalletSwitcher({
  discoveredWallets,
  selectedWallet,
  onSelectWallet,
  onSelectTab,
  compact = false,
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const switcherRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDocClick = (e) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [menuOpen])

  const verifiedWallets = discoveredWallets.filter((w) => w.verified)

  return (
    <div className={`switcher-wrap ${compact ? 'switcher-compact' : ''}`} ref={switcherRef}>
      <button
        type="button"
        className="switcher-pill"
        onClick={() => setMenuOpen((o) => !o)}
        aria-expanded={menuOpen}
        title={selectedWallet ? `Active wallet: ${selectedWallet.address}` : 'Select Smart Wallet'}
      >
        <span className="switcher-left">
          <span className={`switcher-badge ${selectedWallet ? 'active' : ''}`}>
            {selectedWallet ? `${selectedWallet.threshold}/${selectedWallet.owners.length}` : 'AA'}
          </span>
          <span className="switcher-label">
            {selectedWallet ? shortAddr(selectedWallet.address) : compact ? 'Wallet' : 'Select Wallet'}
          </span>
        </span>
        <IconChevronDown size={14} />
      </button>

      {menuOpen && (
        <div className="switcher-menu" role="menu">
          {verifiedWallets.length === 0 ? (
            <button
              type="button"
              className="switcher-item"
              onClick={() => {
                setMenuOpen(false)
                onSelectTab('wallets')
              }}
            >
              <span>Create or verify wallet</span>
              <span className="dim">→</span>
            </button>
          ) : (
            verifiedWallets.map((w) => {
              const isSelected = selectedWallet?.address === w.address
              return (
                <button
                  key={w.address}
                  type="button"
                  className={`switcher-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onSelectWallet(w)
                    setMenuOpen(false)
                  }}
                >
                  <span className="mono">{shortAddr(w.address)}</span>
                  <span className="dim">
                    {w.threshold}-of-{w.owners.length}
                  </span>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
