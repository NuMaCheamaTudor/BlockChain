import React from 'react'
import { indicativeUsd } from '../utils/useEthUsd.js'

export default function UsdEstimate({ value, quote }) {
  if (value === null || value === undefined || value === '') return null
  const estimate = indicativeUsd(value, quote)
  if (!estimate && quote.price) return null
  return (
    <span className="dim" title={quote.updatedAt ? `Price update: ${new Date(Number(quote.updatedAt) * 1000).toISOString()}` : undefined}>
      {estimate ? `≈ ${estimate} · ${quote.label}` : quote.label}
    </span>
  )
}
