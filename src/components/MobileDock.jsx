import React from 'react'
import { NAV_ITEMS } from './Sidebar.jsx'
import { useSlidingIndicator } from '../utils/useSlidingIndicator.js'

/**
 * Icon-only floating translucent bottom pill dock for mobile & narrow viewports
 * with a smooth sliding indicator pill between icons.
 */
export default function MobileDock({ activeTab, onSelectTab, eventCount }) {
  const { containerRef, setItemRef, indicator } = useSlidingIndicator(activeTab, eventCount)

  return (
    <nav className="mobile-dock" aria-label="Mobile navigation" ref={containerRef}>
      {indicator.ready && (
        <span
          aria-hidden="true"
          className={`mobile-dock-glider ${indicator.animate ? 'animate' : ''}`}
          style={{
            width: `${indicator.width}px`,
            height: `${indicator.height}px`,
            transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
          }}
        />
      )}

      {NAV_ITEMS.map(({ id, label, Icon }) => {
        const isActive = activeTab === id
        return (
          <button
            key={id}
            ref={setItemRef(id)}
            type="button"
            className={`mobile-dock-btn ${isActive ? 'active' : ''}`}
            onClick={() => onSelectTab(id)}
            aria-label={label}
            title={label}
          >
            <Icon size={19} />
            {id === 'activity' && eventCount > 0 && <span className="mobile-dock-dot" />}
          </button>
        )
      })}
    </nav>
  )
}
