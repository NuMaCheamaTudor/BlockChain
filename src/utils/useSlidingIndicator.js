import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' && typeof document !== 'undefined' ? useLayoutEffect : useEffect

/**
 * Tracks the active button's offset box inside a relatively positioned nav container
 * so a single background pill/glider can smoothly slide between items.
 */
export function useSlidingIndicator(activeKey, extraDep = null) {
  const containerRef = useRef(null)
  const itemRefs = useRef(new Map())
  const hasMeasuredRef = useRef(false)

  const [indicator, setIndicator] = useState({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    ready: false,
    animate: false,
  })

  const setItemRef = useCallback((key) => (el) => {
    if (el) {
      itemRefs.current.set(key, el)
    } else {
      itemRefs.current.delete(key)
    }
  }, [])

  const measure = useCallback(() => {
    const el = itemRefs.current.get(activeKey)
    const container = containerRef.current
    if (!el || !container) return
    const next = {
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    }
    if (next.width === 0 && next.height === 0) return

    const shouldAnimate = hasMeasuredRef.current
    hasMeasuredRef.current = true
    setIndicator({
      ...next,
      ready: true,
      animate: shouldAnimate,
    })
  }, [activeKey])

  useIsomorphicLayoutEffect(() => {
    measure()
  }, [measure, extraDep])

  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    observer.observe(container)
    return () => observer.disconnect()
  }, [measure])

  return { containerRef, setItemRef, indicator }
}
