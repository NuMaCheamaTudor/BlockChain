/**
 * Zero-duplication adapter for M2's client modules (UserOperation.js & SignatureUtils.js).
 *
 * Decision 1A: On feature/web3-frontend standalone (branched from phase-0/bootstrap),
 * M2's files are not yet merged, so import.meta.glob returns empty matches and `npm run build`
 * succeeds cleanly without duplicating any hashing, approval codec, or bundler logic.
 * As soon as M2 merges (or on a local integration branch), these globs automatically bind
 * directly to M2's canonical exports.
 */

const uoModules = import.meta.glob('./UserOperation.js', { eager: true })
const sigModules = import.meta.glob('./SignatureUtils.js', { eager: true })

const uo = uoModules['./UserOperation.js'] ?? null
const sig = sigModules['./SignatureUtils.js'] ?? null

const requiredUo = ['prepare', 'inspect', 'importProposal', 'exportProposal', 'submit', 'receipt']
const requiredSig = ['signApproval', 'addApproval', 'verifyApprovals', 'encodeSignatures']

const hasUo = Boolean(uo && requiredUo.every((fn) => typeof uo[fn] === 'function'))
const hasSig = Boolean(sig && requiredSig.every((fn) => typeof sig[fn] === 'function'))

export const m2Available = hasUo && hasSig
export const m2HasQuote = Boolean(uo && typeof uo.quote === 'function')

export const m2StatusMessage = m2Available
  ? m2HasQuote
    ? 'M2 client modules loaded (UserOperation.js with quote + SignatureUtils.js).'
    : 'M2 client modules loaded (UserOperation.js + SignatureUtils.js).'
  : 'M2 client modules (src/utils/UserOperation.js & src/utils/SignatureUtils.js) are not present on this branch yet. Proposal quoting, signing, JSON import/export and bundler submission activate automatically once M2 is integrated.'

export const m2 = m2Available
  ? {
      pack: uo.pack,
      quote: uo.quote ?? null,
      prepare: uo.prepare,
      inspect: uo.inspect,
      importProposal: uo.importProposal,
      exportProposal: uo.exportProposal,
      submit: uo.submit,
      receipt: uo.receipt,
      signApproval: sig.signApproval,
      verifyApprovals: sig.verifyApprovals,
      addApproval: sig.addApproval,
      encodeSignatures: sig.encodeSignatures,
    }
  : null
