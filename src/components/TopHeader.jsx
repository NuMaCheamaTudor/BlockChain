import React from 'react'
import { ANVIL_CHAIN_ID, formatTokenAmount, shortAddr } from '../utils/EthersUtils.js'
import WalletSwitcher from './WalletSwitcher.jsx'
import { IconLogo } from './Icons.jsx'

export default function TopHeader({
  title,
  session,
  eoaBalance,
  connecting,
  onConnect,
  onSwitchNetwork,
  onDisconnect,
  discoveredWallets,
  selectedWallet,
  onSelectWallet,
  onSelectTab,
}) {
  const wrongChain = session && session.chainId !== ANVIL_CHAIN_ID

  return (
    <header className="top-header">
      <div className="top-title-row">
        <span className="mobile-logo-only">
          <IconLogo size={18} />
        </span>
        <h1 className="top-title">{title}</h1>
        <div className="mobile-switcher-only">
          <WalletSwitcher
            compact
            discoveredWallets={discoveredWallets}
            selectedWallet={selectedWallet}
            onSelectWallet={onSelectWallet}
            onSelectTab={onSelectTab}
          />
        </div>
      </div>

      <div className="top-actions">
        {session ? (
          <>
            <span className={wrongChain ? 'pill pill-danger' : 'pill pill-blue'}>
              <span className="dot" />
              <span className="hide-xs">{wrongChain ? `Chain ${session.chainId.toString()}` : 'Anvil · 31337'}</span>
              <span className="show-xs-only">{wrongChain ? session.chainId.toString() : '31337'}</span>
            </span>

            {wrongChain && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onSwitchNetwork}>
                Switch
              </button>
            )}

            <span className="pill pill-mono" title={`Connected EOA: ${session.address}`}>
              <span className="dot dot-pink" />
              {shortAddr(session.address)}
              {eoaBalance !== null && eoaBalance !== undefined && (
                <span className="dim hide-xs">· {formatTokenAmount(eoaBalance, 18, 4)} ETH</span>
              )}
            </span>

            <button type="button" className="btn btn-ghost btn-sm" onClick={onDisconnect}>
              <span className="hide-xs">Disconnect</span>
              <span className="show-xs-only">Exit</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onConnect}
            disabled={connecting}
          >
            {connecting ? 'Waiting…' : 'Connect MetaMask'}
          </button>
        )}
      </div>
    </header>
  )
}
