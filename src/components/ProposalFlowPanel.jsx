import React, { useEffect, useRef, useState } from 'react'
import { getAddress, isAddress, ZeroAddress } from 'ethers'
import {
  depositEntryPoint,
  formatTokenAmount,
  mapError,
  parseBigIntInput,
  parseTokenAmount,
  shortAddr,
  shortHash,
} from '../utils/EthersUtils.js'
import { m2, m2Available, m2HasQuote, m2StatusMessage } from '../utils/M2Adapter.js'
import {
  loadLocalProposal,
  loadPendingOp,
  saveLocalProposal,
  savePendingOp,
} from '../utils/storage.js'
import { getMockProposalScenario } from '../utils/mockData.js'
import { IconFlame, IconProposal, IconShield } from './Icons.jsx'

const POLL_INTERVAL_MS = 1000
const MAX_POLL_ATTEMPTS = 45

function computeLifecycleState({ proposal, view, phase, receiptResult }) {
  if (phase === 'waiting_metamask') return 'waiting_metamask'
  if (phase === 'user_rejected') return 'user_rejected'
  if (phase === 'rejected_before_exec') return 'rejected_before_exec'
  if (phase === 'pending') return 'pending'
  if (phase === 'unknown') return 'unknown'
  if (receiptResult?.status === 'success') return 'success'
  if (receiptResult?.status === 'failed') return 'failed'
  if (!proposal || !view) return 'draft'
  const count = proposal.signatures?.length ?? 0
  if (count >= view.threshold) return 'ready'
  if (count > 0) return 'partially_signed'
  return 'draft'
}

function computeBarPercent(val, maxVal) {
  if (val === null || val === undefined || maxVal === null || maxVal === undefined || maxVal <= 0n) {
    return 18
  }
  const pct = Number((val * 100n) / maxVal)
  return Math.max(18, Math.min(100, pct))
}

export default function ProposalFlowPanel({
  ctx,
  session,
  selectedWallet,
  walletBalances,
  isFixture,
  fingerprint,
  tokenSymbol = 'TKN',
  tokenDecimals = 18,
  onAfterStateChange,
  mockMode = false,
  mockScenario = 'ready',
}) {
  const [asset, setAsset] = useState('ETH')
  const [recipient, setRecipient] = useState('')
  const [amountInput, setAmountInput] = useState('0.01')

  const [quoteOffer, setQuoteOffer] = useState(null)
  const [callGasInput, setCallGasInput] = useState('')
  const [verifGasInput, setVerifGasInput] = useState('')
  const [preVerifGasInput, setPreVerifGasInput] = useState('')
  const [maxFeeInput, setMaxFeeInput] = useState('')
  const [priorityFeeInput, setPriorityFeeInput] = useState('')
  const [quoting, setQuoting] = useState(false)

  const [proposal, setProposal] = useState(null)
  const [view, setView] = useState(null)

  const [phase, setPhase] = useState('idle')
  const [pendingOp, setPendingOp] = useState(null)
  const [receiptResult, setReceiptResult] = useState(null)
  const [busyAction, setBusyAction] = useState(null)
  const [errorInfo, setErrorInfo] = useState(null)
  const [infoBanner, setInfoBanner] = useState(null)

  const [importText, setImportText] = useState('')
  const [showPasteImport, setShowPasteImport] = useState(false)

  const pollRunRef = useRef(0)
  const wasMockRef = useRef(false)
  const contextKey = `${fingerprint || ''}|${ctx?.wallet || ''}`
  const prevContextKeyRef = useRef(contextKey)

  const canUseLive = Boolean(!mockMode && m2Available && ctx?.provider && ctx?.deployment && ctx?.wallet && session)

  // Hydrate or clear UI mockup scenario without touching real localStorage drafts
  useEffect(() => {
    if (mockMode) {
      wasMockRef.current = true
      const sc = getMockProposalScenario(mockScenario)
      setAsset(sc.view.transfer.asset)
      setRecipient(sc.view.transfer.recipient)
      setAmountInput(sc.view.transfer.asset === 'ETH' ? '0.25' : '250')
      setQuoteOffer(sc.quoteOffer)
      setCallGasInput(sc.quoteOffer.limits.callGasLimit.toString())
      setVerifGasInput(sc.quoteOffer.limits.verificationGasLimit.toString())
      setPreVerifGasInput(sc.quoteOffer.limits.preVerificationGas.toString())
      setMaxFeeInput(sc.quoteOffer.fees.maxFeePerGas.toString())
      setPriorityFeeInput(sc.quoteOffer.fees.maxPriorityFeePerGas.toString())
      setProposal(sc.proposal)
      setView(sc.view)
      setPhase(sc.phase)
      setReceiptResult(sc.receiptResult)
      setPendingOp(null)
      setErrorInfo(null)
      setInfoBanner({
        tone: mockScenario === 'failed' ? 'danger' : mockScenario === 'success' ? 'blue' : 'pink',
        title: `Mockup Preview: ${mockScenario.toUpperCase()}`,
        text: 'Showing sample off-chain proposal, gas chart and approvals. Click "Exit Mockup" in the bottom-right corner to return.',
      })
      return
    }

    if (wasMockRef.current) {
      wasMockRef.current = false
      setAsset('ETH')
      setRecipient('')
      setAmountInput('0.01')
      setQuoteOffer(null)
      setCallGasInput('')
      setVerifGasInput('')
      setPreVerifGasInput('')
      setMaxFeeInput('')
      setPriorityFeeInput('')
      setProposal(null)
      setView(null)
      setPhase('idle')
      setReceiptResult(null)
      setPendingOp(null)
      setErrorInfo(null)
      setInfoBanner(null)
    }
  }, [mockMode, mockScenario])

  useEffect(() => {
    if (prevContextKeyRef.current === contextKey) return
    prevContextKeyRef.current = contextKey
    pollRunRef.current += 1

    setQuoteOffer(null)
    setCallGasInput('')
    setVerifGasInput('')
    setPreVerifGasInput('')
    setMaxFeeInput('')
    setPriorityFeeInput('')
    setProposal(null)
    setView(null)
    setPhase('idle')
    setReceiptResult(null)
    setErrorInfo(null)
    setInfoBanner(null)

    if (!fingerprint || !ctx?.wallet) {
      setPendingOp(null)
      return
    }

    const savedPending = loadPendingOp(fingerprint, ctx.wallet)
    setPendingOp(savedPending)
    if (savedPending?.hash) {
      setPhase('unknown')
      setInfoBanner({
        tone: 'blue',
        title: 'Resumable operation found',
        text: `Persisted UserOp ${shortHash(savedPending.hash)} found for this wallet. Click "Resume / Check Status" to poll again.`,
      })
    }

    const savedDraft = loadLocalProposal(fingerprint, ctx.wallet)
    if (savedDraft && m2Available && ctx?.provider && ctx?.deployment) {
      let cancelled = false
      m2.inspect(ctx, savedDraft)
        .then((inspected) => {
          if (cancelled) return
          setProposal(savedDraft)
          setView(inspected)
        })
        .catch(() => {
          if (cancelled) return
          saveLocalProposal(fingerprint, ctx.wallet, null)
        })
      return () => {
        cancelled = true
      }
    }
  }, [contextKey, fingerprint, ctx])

  useEffect(() => {
    return () => {
      pollRunRef.current += 1
    }
  }, [])

  const buildTransfer = () => {
    const trimmed = recipient.trim()
    if (!isAddress(trimmed)) {
      throw Object.assign(new Error('Enter a valid recipient Ethereum address.'), { code: 'INVALID_INPUT' })
    }
    const normRecipient = getAddress(trimmed)
    if (normRecipient === ZeroAddress) {
      throw Object.assign(new Error('Recipient cannot be the zero address.'), { code: 'INVALID_INPUT' })
    }
    if (ctx?.wallet && normRecipient.toLowerCase() === ctx.wallet.toLowerCase()) {
      throw Object.assign(new Error('Recipient cannot be the smart wallet itself.'), { code: 'INVALID_INPUT' })
    }
    const decimals = asset === 'ETH' ? 18 : tokenDecimals
    const amount = parseTokenAmount(amountInput, decimals)
    return { asset, recipient: normRecipient, amount }
  }

  const buildLimitsOverrides = (offer) => {
    if (!offer) return {}
    const overrides = {}
    const checkMin = (raw, minVal, label) => {
      if (!raw.trim()) return undefined
      const val = parseBigIntInput(raw, label)
      if (minVal !== undefined && val < minVal) {
        throw Object.assign(
          new Error(`${label} (${val.toString()}) cannot be below recommended minimum (${minVal.toString()}).`),
          { code: 'ESTIMATION' }
        )
      }
      return val
    }

    const cg = checkMin(callGasInput, offer.recommended?.callGasLimit, 'callGasLimit')
    const vg = checkMin(verifGasInput, offer.recommended?.verificationGasLimit, 'verificationGasLimit')
    const pvg = checkMin(preVerifGasInput, offer.recommended?.preVerificationGas, 'preVerificationGas')
    const mf = checkMin(maxFeeInput, 1n, 'maxFeePerGas')
    const mpf = checkMin(priorityFeeInput, 1n, 'maxPriorityFeePerGas')

    if (cg !== undefined) overrides.callGasLimit = cg
    if (vg !== undefined) overrides.verificationGasLimit = vg
    if (pvg !== undefined) overrides.preVerificationGas = pvg
    if (mf !== undefined) overrides.maxFeePerGas = mf
    if (mpf !== undefined) overrides.maxPriorityFeePerGas = mpf

    if (
      overrides.maxFeePerGas !== undefined &&
      overrides.maxPriorityFeePerGas !== undefined &&
      overrides.maxPriorityFeePerGas > overrides.maxFeePerGas
    ) {
      throw Object.assign(new Error('maxPriorityFeePerGas cannot exceed maxFeePerGas.'), {
        code: 'INVALID_INPUT',
      })
    }
    return overrides
  }

  const handleFieldChange = (setter) => (value) => {
    setter(value)
    setErrorInfo(null)
    if (proposal) {
      setProposal(null)
      setView(null)
      saveLocalProposal(fingerprint, ctx?.wallet, null)
      setInfoBanner({
        tone: 'purple',
        title: 'Collection restarted',
        text: 'Changing transfer fields invalidates the previous UserOp hash and any collected approvals. Quote and prepare again.',
      })
    }
    setQuoteOffer(null)
  }

  const handleQuote = async (useEditedLimits = false) => {
    setErrorInfo(null)
    setInfoBanner(null)
    if (!canUseLive) return
    try {
      const transfer = buildTransfer()
      const overrides = useEditedLimits ? buildLimitsOverrides(quoteOffer) : {}
      setQuoting(true)
      if (!m2HasQuote) {
        throw Object.assign(new Error('M2 UserOperation.quote is not exported.'), { code: 'ESTIMATION' })
      }
      const offer = await m2.quote(ctx, transfer, overrides)
      setQuoteOffer(offer)
      setCallGasInput(offer.limits.callGasLimit.toString())
      setVerifGasInput(offer.limits.verificationGasLimit.toString())
      setPreVerifGasInput(offer.limits.preVerificationGas.toString())
      setMaxFeeInput(offer.fees.maxFeePerGas.toString())
      setPriorityFeeInput(offer.fees.maxPriorityFeePerGas.toString())
    } catch (err) {
      setErrorInfo(mapError(err))
    } finally {
      setQuoting(false)
    }
  }

  const handleQuickTopUp = async (requiredWei, currentDepositWei) => {
    setErrorInfo(null)
    setInfoBanner(null)
    try {
      const depositNow = currentDepositWei ?? walletBalances?.deposit ?? 0n
      const shortfall = requiredWei > depositNow ? requiredWei - depositNow : requiredWei
      if (shortfall <= 0n) return
      setBusyAction('topup')
      setPhase('waiting_metamask')
      const mined = await depositEntryPoint(ctx, shortfall)
      setPhase('idle')
      setInfoBanner({
        tone: 'blue',
        title: 'EntryPoint deposit topped up',
        text: `Deposited ${formatTokenAmount(shortfall, 18)} ETH in block #${mined.blockNumber}.`,
      })
      await onAfterStateChange()
      if (proposal && m2Available) {
        const refreshedView = await m2.inspect(ctx, proposal)
        setView(refreshedView)
      }
    } catch (err) {
      const mapped = mapError(err)
      setPhase(mapped.code === 'ACTION_REJECTED' ? 'user_rejected' : 'idle')
      setErrorInfo(mapped)
    } finally {
      setBusyAction(null)
    }
  }

  const handlePrepare = async () => {
    setErrorInfo(null)
    setInfoBanner(null)
    setReceiptResult(null)
    if (!canUseLive) return
    try {
      const transfer = buildTransfer()
      const overrides = quoteOffer ? buildLimitsOverrides(quoteOffer) : {}
      setBusyAction('prepare')
      const freshProposal = await m2.prepare(ctx, transfer, overrides)
      const freshView = await m2.inspect(ctx, freshProposal)
      setProposal(freshProposal)
      setView(freshView)
      setPhase('idle')
      saveLocalProposal(fingerprint, ctx.wallet, freshProposal)
      setInfoBanner({
        tone: 'pink',
        title: 'Proposal frozen & ready for signatures',
        text: `Review every decoded field below before signing. Hash ${shortHash(freshProposal.userOpHash)}.`,
      })
    } catch (err) {
      setErrorInfo(mapError(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleSign = async () => {
    if (!canUseLive || !proposal || !view) return
    setErrorInfo(null)
    setInfoBanner(null)
    try {
      const liveView = await m2.inspect(ctx, proposal)
      setView(liveView)

      setBusyAction('sign')
      setPhase('waiting_metamask')
      const signer = await ctx.provider.getSigner()
      const approval = await m2.signApproval(signer, proposal.userOpHash)
      const updated = m2.addApproval(proposal, approval, liveView.owners, liveView.threshold)
      const verifiedView = await m2.inspect(ctx, updated)
      setProposal(updated)
      setView(verifiedView)
      setPhase('idle')
      saveLocalProposal(fingerprint, ctx.wallet, updated)
      setInfoBanner({
        tone: 'blue',
        title: 'Approval verified & added',
        text: `Signed by ${shortAddr(approval.signer)} (${updated.signatures.length}/${verifiedView.threshold} verified approvals).`,
      })
    } catch (err) {
      const mapped = mapError(err)
      setPhase(mapped.code === 'ACTION_REJECTED' ? 'user_rejected' : 'idle')
      setErrorInfo(mapped)
    } finally {
      setBusyAction(null)
    }
  }

  const handleExport = () => {
    if (!proposal || !m2Available) return
    try {
      const text = m2.exportProposal(proposal)
      const blob = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const nonceHex = proposal.userOperation?.nonce ?? '0x0'
      a.href = url
      a.download = `proposal-${shortAddr(ctx.wallet).replace('…', '-')}-${nonceHex}.json`
      a.click()
      URL.revokeObjectURL(url)
      setInfoBanner({
        tone: 'blue',
        title: 'Proposal exported',
        text: `Downloaded canonical v1 JSON (${text.length} bytes, ${proposal.signatures.length} signature(s)). Share privately with another owner.`,
      })
    } catch (err) {
      setErrorInfo(mapError(err))
    }
  }

  const processImportText = async (rawText, mode = 'replace') => {
    if (!canUseLive) return
    setErrorInfo(null)
    setInfoBanner(null)
    try {
      setBusyAction('import')
      const imported = await m2.importProposal(ctx, rawText)
      const inspected = await m2.inspect(ctx, imported)

      if (mode === 'merge' && proposal && proposal.userOpHash === imported.userOpHash) {
        let merged = proposal
        const existingSigners = new Set(merged.signatures.map((s) => s.signer.toLowerCase()))
        let addedCount = 0
        for (const sig of imported.signatures) {
          if (!existingSigners.has(sig.signer.toLowerCase())) {
            merged = m2.addApproval(merged, sig, inspected.owners, inspected.threshold)
            existingSigners.add(sig.signer.toLowerCase())
            addedCount += 1
          }
        }
        const mergedView = await m2.inspect(ctx, merged)
        setProposal(merged)
        setView(mergedView)
        saveLocalProposal(fingerprint, ctx.wallet, merged)
        setInfoBanner({
          tone: 'blue',
          title: 'Approvals merged',
          text: `Verified and merged ${addedCount} new approval(s). Total verified: ${merged.signatures.length}/${mergedView.threshold}.`,
        })
      } else {
        setProposal(imported)
        setView(inspected)
        setQuoteOffer(null)
        setReceiptResult(null)
        setPhase('idle')
        saveLocalProposal(fingerprint, ctx.wallet, imported)
        setInfoBanner({
          tone: 'purple',
          title: 'Proposal imported & verified (not signed)',
          text: `Imported v1 proposal with ${imported.signatures.length}/${inspected.threshold} verified approvals. Inspect all fields before signing.`,
        })
      }
      setImportText('')
      setShowPasteImport(false)
    } catch (err) {
      setErrorInfo(mapError(err))
    } finally {
      setBusyAction(null)
    }
  }

  const handleFileImport = async (e, mode = 'replace') => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const text = await file.text()
    await processImportText(text, mode)
  }

  const pollForReceipt = async (hash) => {
    const myRun = ++pollRunRef.current
    setPhase('pending')
    setErrorInfo(null)

    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
      if (pollRunRef.current !== myRun) return
      try {
        const res = await m2.receipt(ctx, hash)
        if (pollRunRef.current !== myRun) return
        if (res !== null) {
          setReceiptResult(res)
          setPhase(res.status === 'success' ? 'success' : 'failed')
          setPendingOp(null)
          savePendingOp(fingerprint, ctx.wallet, null)
          saveLocalProposal(fingerprint, ctx.wallet, null)
          setInfoBanner(
            res.status === 'success'
              ? {
                  tone: 'blue',
                  title: 'UserOperation succeeded',
                  text: `Outer tx ${shortHash(res.txHash)} mined. Nonce consumed. Balances refreshed.`,
                }
              : {
                  tone: 'danger',
                  title: 'Inner execution failed (nonce consumed)',
                  text: `Outer bundle tx ${shortHash(res.txHash)} was mined, but account execution reverted${res.reason ? `: ${res.reason}` : ''}. Gas was charged from deposit and nonce was consumed.`,
                }
          )
          await onAfterStateChange()
          return
        }
      } catch (err) {
        if (pollRunRef.current !== myRun) return
        setPhase('unknown')
        setErrorInfo(mapError(err))
        setInfoBanner({
          tone: 'purple',
          title: 'Outcome unknown (RPC/bundler interrupted)',
          text: `Operation ${shortHash(hash)} was already submitted. Do not assume failure — click "Resume / Check Status" to query the receipt again.`,
        })
        return
      }
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS))
    }

    if (pollRunRef.current === myRun) {
      setPhase('unknown')
      setInfoBanner({
        tone: 'purple',
        title: 'Polling timed out — outcome unknown',
        text: `Hash ${shortHash(hash)} is saved locally. Click "Resume / Check Status" to poll again.`,
      })
    }
  }

  const handleSubmit = async () => {
    if (!canUseLive || !proposal || !view) return
    setErrorInfo(null)
    setInfoBanner(null)
    setReceiptResult(null)
    try {
      setBusyAction('submit')
      const hash = await m2.submit(ctx, proposal)
      const opRecord = {
        hash,
        wallet: ctx.wallet,
        nonce: proposal.userOperation.nonce,
        transfer: {
          asset: view.transfer.asset,
          recipient: view.transfer.recipient,
          amount: view.transfer.amount.toString(),
        },
        maxCost: view.maxCost.toString(),
        estimatedCost: quoteOffer?.estimatedCost ? quoteOffer.estimatedCost.toString() : null,
        submittedAt: Date.now(),
      }
      setPendingOp(opRecord)
      savePendingOp(fingerprint, ctx.wallet, opRecord)
      setBusyAction(null)
      await pollForReceipt(hash)
    } catch (err) {
      setBusyAction(null)
      setPhase('rejected_before_exec')
      setErrorInfo(mapError(err))
    }
  }

  const handleResumePending = async () => {
    if (!canUseLive || !pendingOp?.hash) return
    await pollForReceipt(pendingOp.hash)
  }

  const handleDiscardProposal = () => {
    pollRunRef.current += 1
    setProposal(null)
    setView(null)
    setQuoteOffer(null)
    setReceiptResult(null)
    setPendingOp(null)
    setPhase('idle')
    setErrorInfo(null)
    setInfoBanner(null)
    if (fingerprint && ctx?.wallet) {
      saveLocalProposal(fingerprint, ctx.wallet, null)
      savePendingOp(fingerprint, ctx.wallet, null)
    }
  }

  const lifecycle = computeLifecycleState({ proposal, view, phase, receiptResult })
  const verifiedCount = proposal && view ? proposal.signatures.length : 0
  const threshold = view?.threshold ?? selectedWallet?.threshold ?? 0
  const connectedAddr = session?.address?.toLowerCase() ?? ''
  const isOwner = Boolean(view?.owners?.some((o) => o.toLowerCase() === connectedAddr))
  const alreadySigned = Boolean(
    proposal?.signatures?.some((s) => s.signer.toLowerCase() === connectedAddr)
  )
  const canSign = Boolean(
    canUseLive && proposal && view && isOwner && !alreadySigned && verifiedCount < view.threshold && !busyAction
  )
  const depositEnough = Boolean(view && view.deposit >= view.maxCost)
  const canSubmit = Boolean(
    canUseLive &&
      proposal &&
      view &&
      verifiedCount === view.threshold &&
      depositEnough &&
      !busyAction &&
      phase !== 'pending' &&
      !receiptResult
  )

  const stepClass = (step) => {
    const order = ['draft', 'partially_signed', 'ready', 'pending', 'done']
    const currentIdx =
      lifecycle === 'success' || lifecycle === 'failed'
        ? 4
        : lifecycle === 'pending' || lifecycle === 'unknown'
          ? 3
          : lifecycle === 'ready'
            ? 2
            : lifecycle === 'partially_signed'
              ? 1
              : 0
    const idx = order.indexOf(step)
    if (step === 'done' && lifecycle === 'failed') return 'step-pill failed'
    if (idx < currentIdx) return 'step-pill done'
    if (idx === currentIdx) return 'step-pill current'
    return 'step-pill'
  }

  const maxBound = view?.maxCost ?? quoteOffer?.maxCost ?? null
  const estPct = computeBarPercent(quoteOffer?.estimatedCost, maxBound)
  const maxPct = maxBound ? 100 : 18
  const actualPct = computeBarPercent(receiptResult?.actualGasCost, maxBound)

  return (
    <div className="stack" style={{ gap: '18px' }}>
      {!m2Available && !mockMode && (
        <div className="banner banner-purple">
          <div>
            <div className="banner-title">Awaiting M2 Client Modules</div>
            <div className="banner-text">{m2StatusMessage}</div>
          </div>
          <span className="pill pill-purple">M2 Adapter Standby</span>
        </div>
      )}

      {/* Lifecycle Stepper */}
      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-pink">
              <IconProposal size={14} />
            </span>
            <div>
              <h2 className="surface-title">Proposal Lifecycle &amp; Off-Chain Approvals</h2>
              <p className="surface-sub">
                Local proposals remain off-chain and strictly separate from executed on-chain history.
              </p>
            </div>
          </div>

          <div className="row">
            <span className="pill pill-purple">Local Off-Chain Workspace</span>
            {(proposal || pendingOp || receiptResult) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleDiscardProposal}>
                New Proposal
              </button>
            )}
          </div>
        </div>

        <div className="stepper">
          <span className={stepClass('draft')}>1. Draft &amp; Quote</span>
          <span className={stepClass('partially_signed')}>2. Partially Signed</span>
          <span className={stepClass('ready')}>3. Ready ({verifiedCount}/{threshold || 'M'})</span>
          <span className={stepClass('pending')}>4. Submitted / Pending</span>
          <span className={stepClass('done')}>
            5. {lifecycle === 'failed' ? 'Failed (Inner Revert)' : 'Succeeded'}
          </span>

          {lifecycle === 'waiting_metamask' && (
            <span className="pill pill-pink">Waiting for MetaMask…</span>
          )}
          {lifecycle === 'user_rejected' && (
            <span className="pill pill-danger">Rejected by User (4001 · Proposal Intact)</span>
          )}
          {lifecycle === 'rejected_before_exec' && (
            <span className="pill pill-danger">Rejected Before Execution (Nonce Intact)</span>
          )}
          {lifecycle === 'unknown' && (
            <span className="pill pill-purple">Outcome Unknown · Resumable</span>
          )}
        </div>

        {infoBanner && (
          <div className={`banner banner-${infoBanner.tone}`}>
            <div>
              <div className="banner-title">{infoBanner.title}</div>
              <div className="banner-text">{infoBanner.text}</div>
            </div>
          </div>
        )}

        {errorInfo && (
          <div className="banner banner-danger">
            <div>
              <div className="banner-title">
                [{errorInfo.code}] {errorInfo.title}
              </div>
              <div className="banner-text">
                {errorInfo.message}
                {errorInfo.action ? ` — ${errorInfo.action}` : ''}
              </div>
            </div>
            {errorInfo.code === 'INSUFFICIENT_FUNDS' && errorInfo.required !== undefined && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={Boolean(busyAction)}
                onClick={() => handleQuickTopUp(errorInfo.required, errorInfo.deposit)}
              >
                Top-up Deposit
              </button>
            )}
          </div>
        )}

        {pendingOp && (phase === 'unknown' || phase === 'pending') && (
          <div className="list-item">
            <div className="stack" style={{ gap: '4px' }}>
              <span className="mono">Pending UserOp: {pendingOp.hash}</span>
              <span className="dim">
                Nonce {pendingOp.nonce} · Max Reserved {formatTokenAmount(BigInt(pendingOp.maxCost), 18)} ETH
              </span>
            </div>
            <button
              type="button"
              className="btn btn-blue btn-sm"
              disabled={phase === 'pending' || !canUseLive}
              onClick={handleResumePending}
            >
              {phase === 'pending' ? 'Polling Receipt…' : 'Resume / Check Status'}
            </button>
          </div>
        )}
      </section>

      <div className="section-divider">
        <span className="section-line" />
        <span className="section-pill">
          <span className="section-diamond" />
          Step 1 · Transfer &amp; Gas Control
          <span className="section-diamond" />
        </span>
        <span className="section-line" />
      </div>

      {/* Transfer Input + Gas Quote & Nexio-style Bar Comparison */}
      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-blue">
              <IconFlame size={14} />
            </span>
            <div>
              <h3 className="surface-title">Transfer &amp; Gas Estimation</h3>
              <p className="surface-sub">
                Quote read-only first, optionally raise limits above recommended minimums, then freeze the proposal.
              </p>
            </div>
          </div>

          <div className="segmented" role="group" aria-label="Asset selection">
            <button
              type="button"
              className={`segmented-btn ${asset === 'ETH' ? 'active' : ''}`}
              onClick={() => handleFieldChange(setAsset)('ETH')}
            >
              ETH
            </button>
            <button
              type="button"
              className={`segmented-btn ${asset === 'TKN' ? 'active' : ''}`}
              onClick={() => handleFieldChange(setAsset)('TKN')}
            >
              {tokenSymbol}
            </button>
          </div>
        </div>

        {isFixture && asset === 'TKN' && (
          <div className="banner banner-purple">
            <div>
              <div className="banner-title">Fixture Mode Notice</div>
              <div className="banner-text">
                TKN calldata encodes properly, but the Phase 0 fixture probe only allows ETH transfers and will reject TKN with ESTIMATION InvalidCall() until M1 merges.
              </div>
            </div>
          </div>
        )}

        <div className="two-col">
          <div className="field">
            <label className="field-label" htmlFor="prop-recipient">
              Recipient Address
            </label>
            <input
              id="prop-recipient"
              className="input input-mono"
              placeholder="0x…"
              value={recipient}
              onChange={(e) => handleFieldChange(setRecipient)(e.target.value)}
              disabled={!canUseLive || Boolean(busyAction)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="prop-amount">
              <span>Amount ({asset === 'ETH' ? 'ETH' : tokenSymbol})</span>
              <span className="dim">
                Available:{' '}
                {walletBalances
                  ? formatTokenAmount(
                      asset === 'ETH' ? walletBalances.eth : walletBalances.token,
                      asset === 'ETH' ? 18 : tokenDecimals
                    )
                  : '—'}
              </span>
            </label>
            <input
              id="prop-amount"
              className="input input-mono"
              placeholder="0.01"
              value={amountInput}
              onChange={(e) => handleFieldChange(setAmountInput)(e.target.value)}
              disabled={!canUseLive || Boolean(busyAction)}
            />
          </div>
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn-blue"
            disabled={!canUseLive || quoting || Boolean(busyAction)}
            onClick={() => handleQuote(false)}
          >
            {quoting ? 'Quoting Bundler…' : 'Quote Gas & Fees'}
          </button>

          {quoteOffer && (
            <button
              type="button"
              className="btn btn-purple"
              disabled={!canUseLive || quoting || Boolean(busyAction)}
              onClick={() => handleQuote(true)}
            >
              Preview Edited Limits
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary"
            disabled={!canUseLive || quoting || Boolean(busyAction)}
            onClick={handlePrepare}
          >
            {busyAction === 'prepare' ? 'Preparing…' : 'Prepare & Freeze Proposal'}
          </button>
        </div>

        {(quoteOffer || view || receiptResult) && (
          <div className="stack menu-bloom">
            <hr className="divider" />

            {/* Nexio-inspired Three Cost Comparison Chart */}
            <div className="bar-chart" aria-label="Three gas cost figures comparison">
              <div className="bar-col">
                <div className="row-between">
                  <span className="dim">1. Estimated Cost</span>
                  <span className="pill pill-blue" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                    Info
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill bar-fill-muted" style={{ height: `${estPct}%` }} />
                </div>
                <div className="metric-value" style={{ fontSize: '1.15rem' }}>
                  {quoteOffer ? `${formatTokenAmount(quoteOffer.estimatedCost, 18)} ETH` : '—'}
                </div>
                <div className="metric-sub">
                  {quoteOffer ? `${quoteOffer.estimatedCost.toString()} wei` : 'Run Quote'}
                </div>
              </div>

              <div className="bar-col">
                <div className="row-between">
                  <span className="dim">2. Maximum Reserved</span>
                  <span className="pill pill-pink" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                    Bound
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill bar-fill-pink" style={{ height: `${maxPct}%` }} />
                </div>
                <div className="metric-value" style={{ fontSize: '1.15rem' }}>
                  {maxBound ? `${formatTokenAmount(maxBound, 18)} ETH` : '—'}
                </div>
                <div className="metric-sub">
                  {maxBound ? `${maxBound.toString()} wei` : '—'} · Deposit{' '}
                  {formatTokenAmount(view?.deposit ?? quoteOffer?.deposit ?? walletBalances?.deposit, 18)} ETH
                </div>
              </div>

              <div className="bar-col">
                <div className="row-between">
                  <span className="dim">3. Actual Charged</span>
                  <span className="pill pill-purple" style={{ padding: '2px 8px', fontSize: '0.67rem' }}>
                    On-chain
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill bar-fill-purple" style={{ height: `${actualPct}%` }} />
                </div>
                <div className="metric-value" style={{ fontSize: '1.15rem' }}>
                  {receiptResult ? `${formatTokenAmount(receiptResult.actualGasCost, 18)} ETH` : 'Pending'}
                </div>
                <div className="metric-sub">
                  {receiptResult
                    ? `${receiptResult.actualGasCost.toString()} wei · ${receiptResult.actualGasUsed.toString()} gas`
                    : 'Never exceeds Maximum Reserved'}
                </div>
              </div>
            </div>

            {quoteOffer && (
              <>
                <p className="dim" style={{ margin: 0 }}>
                  Raw estimate: call {quoteOffer.estimate.callGasLimit.toString()} · verif{' '}
                  {quoteOffer.estimate.verificationGasLimit.toString()} · preVerif{' '}
                  {quoteOffer.estimate.preVerificationGas.toString()}. Recommended minimums (≥125% &amp; floor): call{' '}
                  {quoteOffer.recommended.callGasLimit.toString()} · verif{' '}
                  {quoteOffer.recommended.verificationGasLimit.toString()} · preVerif{' '}
                  {quoteOffer.recommended.preVerificationGas.toString()}. EntryPoint charges 10% of unused callGas above 40,000.
                </p>

                <div className="three-col">
                  <div className="field">
                    <label className="field-label" htmlFor="lim-call">
                      callGasLimit (min {quoteOffer.recommended.callGasLimit.toString()})
                    </label>
                    <input
                      id="lim-call"
                      className="input input-mono"
                      value={callGasInput}
                      onChange={(e) => setCallGasInput(e.target.value)}
                      disabled={Boolean(proposal)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="lim-verif">
                      verificationGasLimit (min {quoteOffer.recommended.verificationGasLimit.toString()})
                    </label>
                    <input
                      id="lim-verif"
                      className="input input-mono"
                      value={verifGasInput}
                      onChange={(e) => setVerifGasInput(e.target.value)}
                      disabled={Boolean(proposal)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="lim-pre">
                      preVerificationGas (min {quoteOffer.recommended.preVerificationGas.toString()})
                    </label>
                    <input
                      id="lim-pre"
                      className="input input-mono"
                      value={preVerifGasInput}
                      onChange={(e) => setPreVerifGasInput(e.target.value)}
                      disabled={Boolean(proposal)}
                    />
                  </div>
                </div>

                <div className="two-col">
                  <div className="field">
                    <label className="field-label" htmlFor="fee-max">
                      maxFeePerGas (wei)
                    </label>
                    <input
                      id="fee-max"
                      className="input input-mono"
                      value={maxFeeInput}
                      onChange={(e) => setMaxFeeInput(e.target.value)}
                      disabled={Boolean(proposal)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="fee-prio">
                      maxPriorityFeePerGas (wei)
                    </label>
                    <input
                      id="fee-prio"
                      className="input input-mono"
                      value={priorityFeeInput}
                      onChange={(e) => setPriorityFeeInput(e.target.value)}
                      disabled={Boolean(proposal)}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <div className="section-divider">
        <span className="section-line" />
        <span className="section-pill">
          <span className="section-diamond" />
          Step 2 · Inspect, Sign &amp; Exchange JSON
          <span className="section-diamond" />
        </span>
        <span className="section-line" />
      </div>

      {/* Inspect, Sign & JSON Exchange */}
      <section className="surface">
        <div className="surface-header">
          <div className="surface-title-group">
            <span className="icon-badge icon-badge-purple">
              <IconShield size={14} />
            </span>
            <div>
              <h3 className="surface-title">Proposal Inspection &amp; Approvals</h3>
              <p className="surface-sub">
                Import validates schema, calldata, hash, nonce and signatures live. Importing never auto-signs.
              </p>
            </div>
          </div>

          <div className="row">
            <label className="btn btn-sm file-label">
              Import .json
              <input
                type="file"
                accept="application/json,.json"
                className="file-input-hidden"
                disabled={!canUseLive || Boolean(busyAction)}
                onChange={(e) => handleFileImport(e, 'replace')}
              />
            </label>

            {proposal && (
              <label className="btn btn-purple btn-sm file-label">
                Merge .json
                <input
                  type="file"
                  accept="application/json,.json"
                  className="file-input-hidden"
                  disabled={!canUseLive || Boolean(busyAction)}
                  onChange={(e) => handleFileImport(e, 'merge')}
                />
              </label>
            )}

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!canUseLive}
              onClick={() => setShowPasteImport((s) => !s)}
            >
              {showPasteImport ? 'Hide Paste' : 'Paste JSON'}
            </button>

            {proposal && (
              <button type="button" className="btn btn-blue btn-sm" onClick={handleExport}>
                Export .json
              </button>
            )}
          </div>
        </div>

        {showPasteImport && (
          <div className="stack menu-bloom">
            <textarea
              className="textarea"
              placeholder="Paste canonical v1 proposal JSON here (max 64 KiB)…"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <div className="row">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!importText.trim() || Boolean(busyAction)}
                onClick={() => processImportText(importText, 'replace')}
              >
                Verify &amp; Import
              </button>
              {proposal && (
                <button
                  type="button"
                  className="btn btn-purple btn-sm"
                  disabled={!importText.trim() || Boolean(busyAction)}
                  onClick={() => processImportText(importText, 'merge')}
                >
                  Verify &amp; Merge Approvals
                </button>
              )}
            </div>
          </div>
        )}

        {!proposal || !view ? (
          <p className="muted">
            No active proposal yet. Prepare a transfer above or import a peer&apos;s <span className="mono">.json</span> proposal file.
          </p>
        ) : (
          <div className="stack menu-bloom">
            <div className="banner banner-pink">
              <div>
                <div className="banner-title">MetaMask personal_sign displays an opaque 32-byte hash</div>
                <div className="banner-text">
                  Verify every decoded field below before approving the signature prompt in MetaMask. Never sign an uninspected hash.
                </div>
              </div>
              <span className="pill pill-pink pill-mono">{shortHash(proposal.userOpHash)}</span>
            </div>

            <div className="kv-list">
              <div className="kv-item">
                <span className="kv-key">Network / EntryPoint</span>
                <span className="kv-val">
                  Chain {proposal.chainId} · {shortAddr(proposal.entryPoint)}
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Smart Wallet &amp; Nonce</span>
                <span className="kv-val">
                  {shortAddr(proposal.userOperation.sender)} · nonce {BigInt(proposal.userOperation.nonce).toString()}
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Asset &amp; Contract</span>
                <span className="kv-val">
                  {view.transfer.asset === 'ETH'
                    ? 'Native ETH'
                    : `${tokenSymbol} (${ctx.deployment.demoToken})`}
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Decoded Recipient</span>
                <span className="kv-val">{view.transfer.recipient}</span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Decoded Amount (Human &amp; Base Units)</span>
                <span className="kv-val">
                  {formatTokenAmount(
                    view.transfer.amount,
                    view.transfer.asset === 'ETH' ? 18 : tokenDecimals
                  )}{' '}
                  {view.transfer.asset === 'ETH' ? 'ETH' : tokenSymbol} ({view.transfer.amount.toString()} units)
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Gas Limits (call / verif / preVerif)</span>
                <span className="kv-val">
                  {BigInt(proposal.userOperation.callGasLimit).toString()} /{' '}
                  {BigInt(proposal.userOperation.verificationGasLimit).toString()} /{' '}
                  {BigInt(proposal.userOperation.preVerificationGas).toString()}
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Fee Caps (maxFee / priority)</span>
                <span className="kv-val">
                  {BigInt(proposal.userOperation.maxFeePerGas).toString()} /{' '}
                  {BigInt(proposal.userOperation.maxPriorityFeePerGas).toString()} wei
                </span>
              </div>
              <div className="kv-item">
                <span className="kv-key">Max Cost vs EntryPoint Deposit</span>
                <span className="kv-val">
                  {formatTokenAmount(view.maxCost, 18)} ETH max · {formatTokenAmount(view.deposit, 18)} ETH deposit
                </span>
              </div>
            </div>

            {!depositEnough && (
              <div className="banner banner-danger">
                <div>
                  <div className="banner-title">EntryPoint deposit below Maximum Reserved cost</div>
                  <div className="banner-text">
                    Shortfall: {formatTokenAmount(view.maxCost - view.deposit, 18)} ETH. Submission will be refused until topped up.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => handleQuickTopUp(view.maxCost, view.deposit)}
                >
                  Top-up Deposit
                </button>
              </div>
            )}

            <div className="stack" style={{ gap: '8px' }}>
              <div className="row-between">
                <span className="muted">
                  Verified Distinct Approvals: <strong>{verifiedCount} / {view.threshold}</strong>
                </span>
                <span className="dim">
                  {!isOwner
                    ? 'Connected EOA is not an owner (can still submit once M approvals are present)'
                    : alreadySigned
                      ? 'Your EOA has already signed. Switch account in MetaMask or export .json for another owner.'
                      : 'Connected EOA is eligible to sign.'}
                </span>
              </div>

              <div className="row">
                {view.owners.map((owner) => {
                  const hasSigned = proposal.signatures.some(
                    (s) => s.signer.toLowerCase() === owner.toLowerCase()
                  )
                  const isMe = owner.toLowerCase() === connectedAddr
                  return (
                    <span
                      key={owner}
                      className={hasSigned ? 'pill pill-pink pill-mono' : 'pill pill-mono'}
                      title={owner}
                    >
                      <span className={`dot ${hasSigned ? 'dot-pink' : ''}`} />
                      {shortAddr(owner)} {isMe ? '(you)' : ''} · {hasSigned ? 'Signed' : 'Pending'}
                    </span>
                  )
                })}
              </div>
            </div>

            <div className="row">
              <button
                type="button"
                className="btn btn-neon"
                disabled={!canSign}
                onClick={handleSign}
              >
                {busyAction === 'sign' ? 'Waiting for MetaMask…' : 'Sign Approval (personal_sign)'}
              </button>

              <button
                type="button"
                className="btn btn-primary"
                disabled={!canSubmit}
                onClick={handleSubmit}
              >
                {busyAction === 'submit'
                  ? 'Submitting to Bundler…'
                  : phase === 'pending'
                    ? 'Pending On-Chain…'
                    : `Submit UserOperation (${verifiedCount}/${view.threshold})`}
              </button>
            </div>
          </div>
        )}
      </section>

      {receiptResult && (
        <section className="surface menu-bloom">
          <div className="surface-header">
            <div className="surface-title-group">
              <span className={`icon-badge ${receiptResult.status === 'success' ? 'icon-badge-blue' : 'icon-badge-pink'}`}>
                <IconProposal size={14} />
              </span>
              <div>
                <h3 className="surface-title">
                  Execution Result —{' '}
                  {receiptResult.status === 'success' ? 'Succeeded' : 'Failed During Execution'}
                </h3>
                <p className="surface-sub">
                  Outer bundle receipt is verified separately from inner account execution status. Nonce is consumed in either case.
                </p>
              </div>
            </div>
            <span
              className={receiptResult.status === 'success' ? 'pill pill-blue' : 'pill pill-danger'}
            >
              {receiptResult.status === 'success' ? 'Inner Success' : 'Inner Execution Reverted'}
            </span>
          </div>

          <div className="kv-list">
            <div className="kv-item">
              <span className="kv-key">UserOperation Hash</span>
              <span className="kv-val">{receiptResult.hash}</span>
            </div>
            <div className="kv-item">
              <span className="kv-key">Outer Bundle Tx Hash</span>
              <span className="kv-val">{receiptResult.txHash}</span>
            </div>
            <div className="kv-item">
              <span className="kv-key">Actual Gas Cost</span>
              <span className="kv-val">
                {formatTokenAmount(receiptResult.actualGasCost, 18)} ETH ({receiptResult.actualGasCost.toString()} wei)
              </span>
            </div>
            <div className="kv-item">
              <span className="kv-key">Actual Gas Used</span>
              <span className="kv-val">{receiptResult.actualGasUsed.toString()} gas</span>
            </div>
            {receiptResult.reason && (
              <div className="kv-item">
                <span className="kv-key">Decoded Revert Reason</span>
                <span className="kv-val" style={{ color: '#ffb8c9' }}>
                  {receiptResult.reason}
                </span>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
