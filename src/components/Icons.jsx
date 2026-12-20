import React from 'react'

export function IconLogo({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="msig-logo-grad" x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4db8ff" />
          <stop offset="50%" stopColor="#b46cff" />
          <stop offset="100%" stopColor="#ff2e97" />
        </linearGradient>
      </defs>
      <path
        d="M5 12L10.5 6.5L13.5 9.5L8 15L5 12Z"
        fill="#f6f6f8"
      />
      <path
        d="M10.5 14.5L16 9L19 12L13.5 17.5L10.5 14.5Z"
        fill="url(#msig-logo-grad)"
      />
    </svg>
  )
}

export function IconWallets({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="3.5" />
      <path d="M16 12.5h5" />
      <circle cx="17.5" cy="12.5" r="0.75" fill="currentColor" />
      <path d="M6 6V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

export function IconCoins({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <ellipse cx="10" cy="7" rx="6" ry="2.8" />
      <path d="M4 7v5c0 1.55 2.69 2.8 6 2.8s6-1.25 6-2.8V7" />
      <path d="M4 12v5c0 1.55 2.69 2.8 6 2.8s6-1.25 6-2.8v-5" />
      <path d="M18.5 10.5v7m-2.5-3.5h5" />
    </svg>
  )
}

export function IconProposal({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  )
}

export function IconActivity({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />
    </svg>
  )
}

export function IconFixture({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
      <circle cx="12" cy="12" r="2.75" />
    </svg>
  )
}

export function IconChevronDown({ size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

export function IconChevronRight({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

export function IconShield({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
    </svg>
  )
}

export function IconFlame({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3c2 3.5 5 5.5 5 9.5a5 5 0 1 1-10 0c0-2.2 1-4.1 2.2-5.5.3 1.7 1.3 2.5 2.3 2.5-.5-2.1-.5-4.3.5-6.5z" />
    </svg>
  )
}
