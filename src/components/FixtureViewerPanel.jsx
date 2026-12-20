import React, { useMemo } from 'react'
import fixtureProposal from '../../docs/proposal.example.json'
import { decodeFixtureCallData, formatTokenAmount, shortAddr } from '../utils/EthersUtils.js'
import { IconFixture } from './Icons.jsx'

const FIXTURE_OWNERS = [
  { label: 'Anvil #1', address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' },
  { label: 'Anvil #2', address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' },
  { label: 'Anvil #3', address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906' },
]

export default function FixtureViewerPanel() {
  const decoded = useMemo(() => {
    try {
      return decodeFixtureCallData(fixtureProposal.userOperation.callData)
    } catch {
      return null
    }
  }, [])

  const gasSummary = useMemo(() => {
    const op = fixtureProposal.userOperation
    const callGas = BigInt(op.callGasLimit)
    const verifGas = BigInt(op.verificationGasLimit)
    const preVerifGas = BigInt(op.preVerificationGas)
    const maxFee = BigInt(op.maxFeePerGas)
    const priorityFee = BigInt(op.maxPriorityFeePerGas)
    const maxCost = (callGas + verifGas + preVerifGas) * maxFee
    return { callGas, verifGas, preVerifGas, maxFee, priorityFee, maxCost }
  }, [])

  return (
    <section className="surface">
      <div className="surface-header">
        <div className="surface-title-group">
          <span className="icon-badge icon-badge-purple">
            <IconFixture size={14} />
          </span>
          <div>
            <h2 className="surface-title">Phase 0 Proposal Fixture (Read-Only)</h2>
            <p className="surface-sub">
              Loaded directly from <span className="mono">docs/proposal.example.json</span> and decoded via the frozen{' '}
              <span className="mono">IMultiSigAccount</span> ABI. No write controls are exposed here.
            </p>
          </div>
        </div>
        <span className="pill pill-purple">READ-ONLY FIXTURE · HISTORICAL BYTES</span>
      </div>

      <div className="banner banner-purple">
        <div>
          <div className="banner-title">Not Live Authorization</div>
          <div className="banner-text">
            These bytes belong strictly to the disposable Phase 0 probe vector (2-of-3 owners: Anvil indices 1, 2 and 3; sending 0.01 ETH to Anvil account 5). Never reuse or treat these approvals as live wallet state.
          </div>
        </div>
      </div>

      <div className="kv-list">
        <div className="kv-item">
          <span className="kv-key">Schema / Chain ID</span>
          <span className="kv-val">
            v{fixtureProposal.schemaVersion} · chain {fixtureProposal.chainId}
          </span>
        </div>
        <div className="kv-item">
          <span className="kv-key">EntryPoint v0.8.0</span>
          <span className="kv-val">{fixtureProposal.entryPoint}</span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Fixture Sender Wallet &amp; Nonce</span>
          <span className="kv-val">
            {fixtureProposal.userOperation.sender} · nonce {BigInt(fixtureProposal.userOperation.nonce).toString()}
          </span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Decoded Action (ABI)</span>
          <span className="kv-val">
            {decoded
              ? `${decoded.fn} → ${formatTokenAmount(decoded.value, 18)} ETH to ${decoded.target} (Anvil #5)`
              : 'Unable to decode callData'}
          </span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Exact Value (wei)</span>
          <span className="kv-val">{decoded ? `${decoded.value.toString()} wei` : '—'}</span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Gas Limits (call / verif / preVerif)</span>
          <span className="kv-val">
            {gasSummary.callGas.toString()} / {gasSummary.verifGas.toString()} / {gasSummary.preVerifGas.toString()}
          </span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Fee Caps (maxFee / priority)</span>
          <span className="kv-val">
            {gasSummary.maxFee.toString()} / {gasSummary.priorityFee.toString()} wei
          </span>
        </div>
        <div className="kv-item">
          <span className="kv-key">Maximum Reserved Gas Cost</span>
          <span className="kv-val">
            {formatTokenAmount(gasSummary.maxCost, 18)} ETH ({gasSummary.maxCost.toString()} wei)
          </span>
        </div>
        <div className="kv-item" style={{ gridColumn: '1 / -1' }}>
          <span className="kv-key">Fixture userOpHash</span>
          <span className="kv-val">{fixtureProposal.userOpHash}</span>
        </div>
      </div>

      <div className="stack" style={{ gap: '8px' }}>
        <span className="muted">Fixture Owner Set (Anvil #1, #2, #3) &amp; Recorded Approvals ({fixtureProposal.signatures.length}/2):</span>
        <div className="row">
          {FIXTURE_OWNERS.map((owner) => {
            const signed = fixtureProposal.signatures.some(
              (s) => s.signer.toLowerCase() === owner.address.toLowerCase()
            )
            return (
              <span
                key={owner.address}
                className={signed ? 'pill pill-pink pill-mono' : 'pill pill-mono'}
                title={owner.address}
              >
                <span className={`dot ${signed ? 'dot-pink' : ''}`} />
                {owner.label} · {shortAddr(owner.address)} · {signed ? 'Recorded' : 'Unsigned'}
              </span>
            )
          })}
        </div>
      </div>
    </section>
  )
}
