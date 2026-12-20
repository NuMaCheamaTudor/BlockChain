import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_BUNDLER_URL,
  balances,
  connect,
  discoverWallets,
  inspectWallet,
  loadDeployment,
  mapError,
  queryHistory,
  reconnectSilent,
  subscribe,
  switchConnectedToAnvil,
  verifyDeployment,
} from './utils/EthersUtils.js'
import { buildFingerprint, reconcileChainFingerprint } from './utils/storage.js'
import { useEthUsd } from './utils/useEthUsd.js'
import Sidebar from './components/Sidebar.jsx'
import TopHeader from './components/TopHeader.jsx'
import MobileDock from './components/MobileDock.jsx'
import WalletPanel from './components/WalletPanel.jsx'
import BalancesFundingPanel from './components/BalancesFundingPanel.jsx'
import ProposalFlowPanel from './components/ProposalFlowPanel.jsx'
import EventHistoryPanel from './components/EventHistoryPanel.jsx'

const TAB_TITLES = {
  wallets: 'Overview & Wallets',
  balances: 'Balances & Gas Reserve',
  proposals: 'Proposals & Gas Control',
  activity: 'On-Chain Activity',
}

export default function App() {
  const [activeTab, setActiveTab] = useState('wallets')

  const [session, setSession] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState(null)
  const deploymentState = loadDeployment()
  const [deployCheck, setDeployCheck] = useState(null)
  const [resetNotice, setResetNotice] = useState(null)

  const [discoveredWallets, setDiscoveredWallets] = useState([])
  const [selectedWallet, setSelectedWallet] = useState(null)
  const [loadingWallets, setLoadingWallets] = useState(false)
  const [eoaBalance, setEoaBalance] = useState(null)
  const [walletBalances, setWalletBalances] = useState(null)
  const [refreshingBalances, setRefreshingBalances] = useState(false)

  const [events, setEvents] = useState([])
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [observerMeta, setObserverMeta] = useState({ active: false, lastEvent: null })

  const sessionSeqRef = useRef(0)
  const walletDataSeqRef = useRef(0)

  const fingerprint = useMemo(() => {
    if (!deployCheck?.ok || !deploymentState.deployment) return null
    return buildFingerprint({
      chainId: deployCheck.chainId,
      deployment: deploymentState.deployment,
      block0Hash: deployCheck.block0Hash,
    })
  }, [deployCheck, deploymentState.deployment])

  const ctx = useMemo(() => {
    if (!session?.provider || !deploymentState.deployment || !deployCheck?.ok) return null
    return {
      provider: session.provider,
      bundlerUrl: DEFAULT_BUNDLER_URL,
      deployment: deploymentState.deployment,
      wallet: selectedWallet?.address ?? null,
    }
  }, [session?.provider, deploymentState.deployment, deployCheck?.ok, selectedWallet?.address])
  const ethUsd = useEthUsd(ctx?.provider, ctx?.deployment.ethUsdOracle, ctx?.deployment.chainId)

  const resetWalletState = useCallback(() => {
    walletDataSeqRef.current += 1
    setDiscoveredWallets([])
    setSelectedWallet(null)
    setWalletBalances(null)
    setEvents([])
    setObserverMeta({ active: false, lastEvent: null })
  }, [])

  const hydrateSession = useCallback(
    async (nextSession) => {
      const mySeq = ++sessionSeqRef.current
      walletDataSeqRef.current += 1
      setSession(nextSession)
      setDeployCheck(null)
      setEoaBalance(null)
      setDiscoveredWallets([])
      setConnectError(null)
      setResetNotice(null)

      if (!nextSession) {
        setEoaBalance(null)
        setDeployCheck(null)
        resetWalletState()
        return
      }

      try {
        const manifest = loadDeployment()
        const [check, eoaEth] = await Promise.all([
          verifyDeployment(nextSession.provider, manifest.deployment),
          nextSession.provider.getBalance(nextSession.address).catch(() => null),
        ])
        if (sessionSeqRef.current !== mySeq) return
        setEoaBalance(eoaEth !== null ? BigInt(eoaEth) : null)

        if (!check.ok) {
          setDeployCheck(check)
          resetWalletState()
          return
        }

        const fp = buildFingerprint({
          chainId: check.chainId,
          deployment: manifest.deployment,
          block0Hash: check.block0Hash,
        })
        const wasReset = reconcileChainFingerprint(fp)
        if (wasReset) {
          setResetNotice(
            'Detected an Anvil chain reset or new deployment. Stale local proposals and pending hashes were cleared. If MetaMask fails with a nonce error, run Settings → Advanced → Clear activity tab data.'
          )
        }

        setLoadingWallets(true)
        const baseCtx = {
          provider: nextSession.provider,
          bundlerUrl: DEFAULT_BUNDLER_URL,
          deployment: manifest.deployment,
          wallet: null,
        }
        const wallets = await discoverWallets(baseCtx, nextSession.address)
        if (sessionSeqRef.current !== mySeq) return
        setDeployCheck(check)
        setDiscoveredWallets(wallets)
        setLoadingWallets(false)

        setSelectedWallet((prev) => {
          if (!prev || wasReset) return null
          const stillValid = wallets.find((w) => w.address === prev.address && w.verified)
          return stillValid ?? null
        })
      } catch (err) {
        if (sessionSeqRef.current !== mySeq) return
        setLoadingWallets(false)
        setConnectError(mapError(err))
      }
    },
    [resetWalletState]
  )

  const handleConnect = async () => {
    setConnectError(null)
    setConnecting(true)
    try {
      const nextSession = await connect({ autoSwitchChain: true })
      await hydrateSession(nextSession)
    } catch (err) {
      setConnectError(mapError(err))
    } finally {
      setConnecting(false)
    }
  }

  const handleSwitchNetwork = async () => {
    setConnectError(null)
    try {
      await switchConnectedToAnvil()
      const nextSession = await reconnectSilent()
      await hydrateSession(nextSession)
    } catch (err) {
      setConnectError(mapError(err))
    }
  }

  const handleDisconnect = () => {
    sessionSeqRef.current += 1
    setSession(null)
    setEoaBalance(null)
    setDeployCheck(null)
    setConnectError(null)
    resetWalletState()
  }

  useEffect(() => {
    const ethereum = typeof window !== 'undefined' ? window.ethereum : null
    if (!ethereum?.on) return

    const onAccountsChanged = async (accounts) => {
      if (!Array.isArray(accounts) || accounts.length === 0) {
        handleDisconnect()
        setConnectError({
          code: 'DISCONNECTED',
          title: 'MetaMask disconnected',
          message: 'Accounts were locked or disconnected in MetaMask. Reconnect to continue.',
          action: '',
        })
        return
      }
      try {
        const nextSession = await reconnectSilent()
        await hydrateSession(nextSession)
      } catch (err) {
        setConnectError(mapError(err))
      }
    }

    const onChainChanged = async () => {
      resetWalletState()
      try {
        const nextSession = await reconnectSilent()
        await hydrateSession(nextSession)
      } catch (err) {
        setConnectError(mapError(err))
      }
    }

    ethereum.on('accountsChanged', onAccountsChanged)
    ethereum.on('chainChanged', onChainChanged)
    return () => {
      ethereum.removeListener?.('accountsChanged', onAccountsChanged)
      ethereum.removeListener?.('chainChanged', onChainChanged)
    }
  }, [hydrateSession, resetWalletState])

  const syncSelectedWalletData = useCallback(async () => {
    if (!ctx?.wallet || !session?.address) {
      setWalletBalances(null)
      setEvents([])
      return
    }
    const mySeq = ++walletDataSeqRef.current
    setRefreshingBalances(true)
    setLoadingEvents(true)
    try {
      const [eoaEth, wBal, wInfo, history] = await Promise.all([
        ctx.provider.getBalance(session.address),
        balances(ctx, ctx.wallet),
        inspectWallet(ctx, ctx.wallet),
        queryHistory(ctx),
      ])
      if (walletDataSeqRef.current !== mySeq) return
      setEoaBalance(BigInt(eoaEth))
      setWalletBalances(wBal)
      setEvents(history)
      if (wInfo.verified) {
        setSelectedWallet((prev) =>
          prev && prev.address === wInfo.address ? { ...prev, ...wInfo } : prev
        )
      }
    } catch (err) {
      if (walletDataSeqRef.current !== mySeq) return
      setConnectError(mapError(err))
    } finally {
      if (walletDataSeqRef.current === mySeq) {
        setRefreshingBalances(false)
        setLoadingEvents(false)
      }
    }
  }, [ctx, session?.address])

  useEffect(() => {
    if (!ctx?.wallet) {
      walletDataSeqRef.current += 1
      setWalletBalances(null)
      setEvents([])
      setRefreshingBalances(false)
      setLoadingEvents(false)
      setObserverMeta({ active: false, lastEvent: null })
      return
    }

    syncSelectedWalletData()

    let disposed = false
    const cleanup = subscribe(ctx, ({ kind, blockNumber }) => {
      if (disposed) return
      setObserverMeta({
        active: true,
        lastEvent: `${kind}${blockNumber !== null ? ` #${blockNumber}` : ''}`,
      })
      syncSelectedWalletData()
    })
    setObserverMeta({ active: true, lastEvent: null })

    return () => {
      disposed = true
      setObserverMeta({ active: false, lastEvent: null })
      cleanup()
    }
  }, [ctx, syncSelectedWalletData])

  const handleRefreshWallets = async () => {
    if (!session || !deploymentState.deployment || !deployCheck?.ok) return
    const mySeq = sessionSeqRef.current
    setLoadingWallets(true)
    try {
      const baseCtx = {
        provider: session.provider,
        bundlerUrl: DEFAULT_BUNDLER_URL,
        deployment: deploymentState.deployment,
        wallet: null,
      }
      const wallets = await discoverWallets(baseCtx, session.address)
      if (sessionSeqRef.current === mySeq) setDiscoveredWallets(wallets)
    } catch (err) {
      if (sessionSeqRef.current === mySeq) setConnectError(mapError(err))
    } finally {
      if (sessionSeqRef.current === mySeq) setLoadingWallets(false)
    }
  }

  const handleWalletCreated = async (created) => {
    const mySeq = sessionSeqRef.current
    await handleRefreshWallets()
    if (created?.verified && sessionSeqRef.current === mySeq) {
      setSelectedWallet(created)
    }
  }

  return (
    <div className="workspace-outer">
      <div className="workspace-frame">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          discoveredWallets={discoveredWallets}
          selectedWallet={selectedWallet}
          onSelectWallet={setSelectedWallet}
          deploymentState={deploymentState}
          eventCount={events.length}
        />

        <div className="workspace-main">
          <TopHeader
            title={TAB_TITLES[activeTab] || 'Multisig AA'}
            session={session}
            eoaBalance={eoaBalance}
            connecting={connecting}
            onConnect={handleConnect}
            onSwitchNetwork={handleSwitchNetwork}
            onDisconnect={handleDisconnect}
            discoveredWallets={discoveredWallets}
            selectedWallet={selectedWallet}
            onSelectWallet={setSelectedWallet}
            onSelectTab={setActiveTab}
          />

          <main className="workspace-content">
            {resetNotice && (
              <div className="banner banner-blue">
                <div>
                  <div className="banner-title">Chain Reset Handled</div>
                  <div className="banner-text">{resetNotice}</div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResetNotice(null)}>
                  Dismiss
                </button>
              </div>
            )}

            {connectError && (
              <div className="banner banner-danger">
                <div>
                  <div className="banner-title">
                    [{connectError.code}] {connectError.title}
                  </div>
                  <div className="banner-text">
                    {connectError.message}
                    {connectError.action ? ` — ${connectError.action}` : ''}
                  </div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConnectError(null)}>
                  Dismiss
                </button>
              </div>
            )}

            {session && deployCheck && !deployCheck.ok && (
              <div className="banner banner-pink">
                <div>
                  <div className="banner-title">Deployment Verification Required</div>
                  <div className="banner-text">{deployCheck.message}</div>
                </div>
                {deployCheck.code === 'WRONG_CHAIN' ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleSwitchNetwork}>
                    Switch to 31337
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => hydrateSession(session)}
                  >
                    Retry Verification
                  </button>
                )}
              </div>
            )}

            <div key={activeTab} className="panel-enter">
              {activeTab === 'wallets' && (
                <WalletPanel
                  ctx={ctx}
                  session={session}
                  discoveredWallets={discoveredWallets}
                  selectedWallet={selectedWallet}
                  loadingWallets={loadingWallets}
                  onRefreshWallets={handleRefreshWallets}
                  onSelectWallet={setSelectedWallet}
                  onWalletCreated={handleWalletCreated}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === 'balances' && (
                <BalancesFundingPanel
                  ctx={ctx}
                  eoaBalance={eoaBalance}
                  walletBalances={walletBalances}
                  ethUsd={ethUsd}
                  tokenSymbol={deployCheck?.tokenSymbol ?? 'TKN'}
                  tokenDecimals={deployCheck?.tokenDecimals ?? 18}
                  refreshing={refreshingBalances}
                  onRefresh={syncSelectedWalletData}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === 'proposals' && (
                <ProposalFlowPanel
                  key={JSON.stringify([fingerprint, ctx?.wallet, session?.address])}
                  ctx={ctx}
                  session={session}
                  selectedWallet={selectedWallet}
                  walletBalances={walletBalances}
                  ethUsd={ethUsd}
                  fingerprint={fingerprint}
                  tokenSymbol={deployCheck?.tokenSymbol ?? 'TKN'}
                  tokenDecimals={deployCheck?.tokenDecimals ?? 18}
                  onAfterStateChange={syncSelectedWalletData}
                />
              )}

              {activeTab === 'activity' && (
                <EventHistoryPanel
                  ctx={ctx}
                  events={events}
                  loading={loadingEvents}
                  observerMeta={observerMeta}
                  onRefresh={syncSelectedWalletData}
                />
              )}

            </div>
          </main>
        </div>
      </div>

      <MobileDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        eventCount={events.length}
      />

    </div>
  )
}
