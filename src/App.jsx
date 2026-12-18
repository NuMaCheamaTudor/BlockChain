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
  switchToAnvil,
  verifyDeployment,
} from './utils/EthersUtils.js'
import { buildFingerprint, reconcileChainFingerprint } from './utils/storage.js'
import {
  MOCK_DEPLOYMENT,
  MOCK_EOA_BALANCE,
  MOCK_EVENTS,
  MOCK_SESSION,
  MOCK_WALLETS,
  MOCK_WALLET_BALANCES,
} from './utils/mockData.js'
import Sidebar from './components/Sidebar.jsx'
import TopHeader from './components/TopHeader.jsx'
import MobileDock from './components/MobileDock.jsx'
import DebugMockupPopup from './components/DebugMockupPopup.jsx'
import WalletPanel from './components/WalletPanel.jsx'
import BalancesFundingPanel from './components/BalancesFundingPanel.jsx'
import ProposalFlowPanel from './components/ProposalFlowPanel.jsx'
import EventHistoryPanel from './components/EventHistoryPanel.jsx'
import FixtureViewerPanel from './components/FixtureViewerPanel.jsx'

const TAB_TITLES = {
  wallets: 'Overview & Wallets',
  balances: 'Balances & Gas Reserve',
  proposals: 'Proposals & Gas Control',
  activity: 'On-Chain Activity',
  fixture: 'Read-Only Fixture',
}

export default function App() {
  const [activeTab, setActiveTab] = useState('wallets')

  const [session, setSession] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState(null)
  const [deploymentState, setDeploymentState] = useState({
    deployment: null,
    isFixture: false,
    source: null,
  })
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

  // UI Debug Mockup state (strictly isolated from real chain/storage state)
  const [mockMode, setMockMode] = useState(false)
  const [mockScenario, setMockScenario] = useState('ready')
  const [mockSelectedWallet, setMockSelectedWallet] = useState(MOCK_WALLETS[0])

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

  const resetWalletState = useCallback(() => {
    walletDataSeqRef.current += 1
    setDiscoveredWallets([])
    setSelectedWallet(null)
    setWalletBalances(null)
    setEvents([])
    setObserverMeta({ active: false, lastEvent: null })
  }, [])

  const refreshManifest = useCallback(async () => {
    const loaded = await loadDeployment({ allowFixtureFallback: true })
    setDeploymentState(loaded)
    return loaded
  }, [])

  useEffect(() => {
    refreshManifest()
  }, [refreshManifest])

  const hydrateSession = useCallback(
    async (nextSession, manifestOverride = null) => {
      const mySeq = ++sessionSeqRef.current
      setSession(nextSession)
      setConnectError(null)
      setResetNotice(null)

      if (!nextSession) {
        setEoaBalance(null)
        setDeployCheck(null)
        resetWalletState()
        return
      }

      try {
        const [manifest, eoaEth] = await Promise.all([
          manifestOverride ? Promise.resolve(manifestOverride) : refreshManifest(),
          nextSession.provider.getBalance(nextSession.address).catch(() => null),
        ])
        if (sessionSeqRef.current !== mySeq) return
        setEoaBalance(eoaEth !== null ? BigInt(eoaEth) : null)

        const check = await verifyDeployment(nextSession.provider, manifest.deployment)
        if (sessionSeqRef.current !== mySeq) return
        setDeployCheck(check)

        if (!check.ok) {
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
        setDiscoveredWallets(wallets)
        setLoadingWallets(false)

        setSelectedWallet((prev) => {
          if (!prev) return null
          const stillValid = wallets.find((w) => w.address === prev.address && w.verified)
          return stillValid ?? null
        })
      } catch (err) {
        if (sessionSeqRef.current !== mySeq) return
        setLoadingWallets(false)
        setConnectError(mapError(err))
      }
    },
    [refreshManifest, resetWalletState]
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
      await switchToAnvil()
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
      setWalletBalances(null)
      setEvents([])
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
    setLoadingWallets(true)
    try {
      const baseCtx = {
        provider: session.provider,
        bundlerUrl: DEFAULT_BUNDLER_URL,
        deployment: deploymentState.deployment,
        wallet: null,
      }
      const wallets = await discoverWallets(baseCtx, session.address)
      setDiscoveredWallets(wallets)
    } catch (err) {
      setConnectError(mapError(err))
    } finally {
      setLoadingWallets(false)
    }
  }

  const handleWalletCreated = async (created) => {
    await handleRefreshWallets()
    if (created?.verified) {
      setSelectedWallet(created)
    }
  }

  const handleEnableMockup = () => {
    setMockSelectedWallet(MOCK_WALLETS[0])
    setMockMode(true)
  }

  const handleExitMockup = () => {
    setMockMode(false)
  }

  const effectiveSession = mockMode ? MOCK_SESSION : session
  const effectiveDeploymentState = mockMode
    ? { deployment: MOCK_DEPLOYMENT, isFixture: false, source: 'ui-mockup' }
    : deploymentState
  const effectiveDiscoveredWallets = mockMode ? MOCK_WALLETS : discoveredWallets
  const effectiveSelectedWallet = mockMode ? mockSelectedWallet : selectedWallet
  const effectiveEoaBalance = mockMode ? MOCK_EOA_BALANCE : eoaBalance
  const effectiveWalletBalances = mockMode ? MOCK_WALLET_BALANCES : walletBalances
  const effectiveEvents = mockMode ? MOCK_EVENTS : events
  const effectiveObserverMeta = mockMode
    ? { active: true, lastEvent: 'UserOperationEvent #18' }
    : observerMeta
  const effectiveCtx = mockMode
    ? {
        provider: null,
        bundlerUrl: DEFAULT_BUNDLER_URL,
        deployment: MOCK_DEPLOYMENT,
        wallet: mockSelectedWallet?.address ?? null,
      }
    : ctx

  return (
    <div className="workspace-outer">
      <div className="workspace-frame">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          discoveredWallets={effectiveDiscoveredWallets}
          selectedWallet={effectiveSelectedWallet}
          onSelectWallet={mockMode ? setMockSelectedWallet : setSelectedWallet}
          deploymentState={effectiveDeploymentState}
          eventCount={effectiveEvents.length}
          m2Override={mockMode}
        />

        <div className="workspace-main">
          <TopHeader
            title={TAB_TITLES[activeTab] || 'Multisig AA'}
            session={effectiveSession}
            eoaBalance={effectiveEoaBalance}
            connecting={connecting}
            onConnect={handleConnect}
            onSwitchNetwork={handleSwitchNetwork}
            onDisconnect={mockMode ? handleExitMockup : handleDisconnect}
            discoveredWallets={effectiveDiscoveredWallets}
            selectedWallet={effectiveSelectedWallet}
            onSelectWallet={mockMode ? setMockSelectedWallet : setSelectedWallet}
            onSelectTab={setActiveTab}
          />

          <main className="workspace-content">
            {mockMode && (
              <div className="banner banner-pink">
                <div>
                  <div className="banner-title">Debug Mockup Mode Active (Simulated UI Data)</div>
                  <div className="banner-text">
                    Displaying sample local wallets, balances, gas chart and logs for UI review. Not connected to live chain state.
                  </div>
                </div>
                <button type="button" className="btn btn-neon btn-sm" onClick={handleExitMockup}>
                  Exit Mockup
                </button>
              </div>
            )}

            {!mockMode && deploymentState.isFixture && (
              <div className="banner banner-purple">
                <div>
                  <div className="banner-title">Fixture Mode Active (Phase 0 Probe Factory)</div>
                  <div className="banner-text">
                    Loaded <span className="mono">{deploymentState.source}</span>. Only 2-of-3 ETH transfers are supported by the fixture probe until M1 merges <span className="mono">MultiSigAccount.sol</span>. Do not present fixture runs as the final production demo.
                  </div>
                </div>
                <span className="pill pill-purple">FIXTURE</span>
              </div>
            )}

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
                  ctx={effectiveCtx}
                  session={effectiveSession}
                  isFixture={effectiveDeploymentState.isFixture}
                  discoveredWallets={effectiveDiscoveredWallets}
                  selectedWallet={effectiveSelectedWallet}
                  loadingWallets={loadingWallets}
                  onRefreshWallets={handleRefreshWallets}
                  onSelectWallet={mockMode ? setMockSelectedWallet : setSelectedWallet}
                  onWalletCreated={handleWalletCreated}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === 'balances' && (
                <BalancesFundingPanel
                  ctx={effectiveCtx}
                  eoaBalance={effectiveEoaBalance}
                  walletBalances={effectiveWalletBalances}
                  tokenSymbol={deployCheck?.tokenSymbol ?? 'TKN'}
                  tokenDecimals={deployCheck?.tokenDecimals ?? 18}
                  refreshing={refreshingBalances}
                  onRefresh={syncSelectedWalletData}
                  onNavigateTab={setActiveTab}
                />
              )}

              {activeTab === 'proposals' && (
                <ProposalFlowPanel
                  ctx={effectiveCtx}
                  session={effectiveSession}
                  selectedWallet={effectiveSelectedWallet}
                  walletBalances={effectiveWalletBalances}
                  isFixture={effectiveDeploymentState.isFixture}
                  fingerprint={fingerprint}
                  tokenSymbol={deployCheck?.tokenSymbol ?? 'TKN'}
                  tokenDecimals={deployCheck?.tokenDecimals ?? 18}
                  onAfterStateChange={syncSelectedWalletData}
                  mockMode={mockMode}
                  mockScenario={mockScenario}
                />
              )}

              {activeTab === 'activity' && (
                <EventHistoryPanel
                  ctx={effectiveCtx}
                  events={effectiveEvents}
                  loading={loadingEvents}
                  observerMeta={effectiveObserverMeta}
                  onRefresh={syncSelectedWalletData}
                  mockMode={mockMode}
                />
              )}

              {activeTab === 'fixture' && <FixtureViewerPanel />}
            </div>
          </main>
        </div>
      </div>

      <MobileDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        eventCount={effectiveEvents.length}
      />

      <DebugMockupPopup
        mockMode={mockMode}
        mockScenario={mockScenario}
        onEnableMockup={handleEnableMockup}
        onChangeScenario={setMockScenario}
        onExitMockup={handleExitMockup}
      />
    </div>
  )
}
