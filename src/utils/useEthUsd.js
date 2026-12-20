import { useEffect, useState } from 'react'
import { Contract, parseEther } from 'ethers'

const ABI = [
  'function readPrice() view returns (uint256 price, uint8 decimals, uint256 updatedAt)',
  'error StalePrice()',
  'error InvalidPrice()',
]
const UNAVAILABLE = { label: 'ETH/USD unavailable' }

export function useEthUsd(provider, address, chainId) {
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!provider || !address) return
    let active = true
    let timer
    async function refresh() {
      let quote
      try {
        const oracle = new Contract(address, ABI, provider)
        const [price, decimals, updatedAt] = await oracle.readPrice()
        quote = {
          price, decimals, updatedAt,
          label: chainId === '31337' ? 'Simulated ETH/USD' : 'Chainlink ETH/USD',
        }
      } catch (error) {
        const reason = { StalePrice: 'stale', InvalidPrice: 'invalid' }[error.revert?.name]
        quote = reason ? { label: `ETH/USD unavailable (${reason})` } : UNAVAILABLE
      }
      if (active) {
        setResult({ provider, address, quote })
        timer = setTimeout(refresh, 30_000)
      }
    }
    refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [provider, address, chainId])

  return result && result.provider === provider && result.address === address ? result.quote : UNAVAILABLE
}

export function indicativeUsd(value, quote) {
  if (!quote.price || value === null || value === undefined || value === '') return null
  let wei
  try {
    wei = typeof value === 'bigint' ? value : parseEther(value)
  } catch {
    return null
  }
  if (wei < 0n) return null
  const scale = 10n ** (18n + quote.decimals)
  const cents = (wei * quote.price * 100n + scale / 2n) / scale
  if (wei > 0n && cents === 0n) return '<$0.01'
  return `$${(cents / 100n).toLocaleString('en-US')}.${String(cents % 100n).padStart(2, '0')}`
}
