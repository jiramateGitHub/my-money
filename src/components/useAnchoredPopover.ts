import { useLayoutEffect, useRef, useState } from 'react'

const viewportGutter = 8
const anchorGap = 6

export function useAnchoredPopover<Anchor extends HTMLElement = HTMLButtonElement>(disabled: boolean, { minWidth, maxWidth = Infinity, maxHeight = Infinity, centerIfClipped = false }: {
  minWidth: number
  maxWidth?: number
  maxHeight?: number
  centerIfClipped?: boolean
}) {
  const trigger = useRef<Anchor>(null)
  const popup = useRef<HTMLDivElement>(null)
  const [expanded, setOpen] = useState(false)
  const open = expanded && !disabled

  useLayoutEffect(() => {
    const anchor = trigger.current
    const panel = popup.current
    if (!open || !anchor || !panel) return

    const viewport = window.visualViewport
    const position = () => {
      if (!panel.matches(':popover-open')) return
      const rect = anchor.getBoundingClientRect()
      const left = (viewport?.offsetLeft ?? 0) + viewportGutter
      const top = (viewport?.offsetTop ?? 0) + viewportGutter
      const right = left + (viewport?.width ?? document.documentElement.clientWidth) - 2 * viewportGutter
      const bottom = top + (viewport?.height ?? window.innerHeight) - 2 * viewportGutter
      const width = Math.min(right - left, maxWidth, Math.max(minWidth, rect.width))
      panel.style.width = width + 'px'
      panel.style.left = Math.max(left, Math.min(rect.left, right - width)) + 'px'

      const contentHeight = panel.firstElementChild?.getBoundingClientRect().height ?? 0
      const style = getComputedStyle(panel)
      const frameHeight = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)
        + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth)
      const preferredHeight = Math.min(maxHeight, contentHeight + frameHeight)
      const below = Math.max(0, bottom - rect.bottom - anchorGap)
      const above = Math.max(0, rect.top - anchorGap - top)
      const fitsBelow = preferredHeight <= below || below >= above
      const available = fitsBelow ? below : above
      const centered = centerIfClipped && preferredHeight > available
      panel.toggleAttribute('data-centered', centered)
      if (centered) {
        const height = Math.min(preferredHeight, bottom - top)
        panel.style.maxHeight = height + 'px'
        panel.style.left = (left + right - width) / 2 + 'px'
        panel.style.top = (top + bottom - height) / 2 + 'px'
        return
      }
      // On very short viewports, keep the controls reachable even if the panel overlaps its trigger.
      const height = Math.min(preferredHeight, bottom - top, Math.max(available, 144))
      panel.style.maxHeight = height + 'px'
      const y = fitsBelow ? rect.bottom + anchorGap : rect.top - anchorGap - height
      panel.style.top = Math.max(top, Math.min(y, bottom - height)) + 'px'
    }

    const syncDismissal = () => {
      if (!panel.matches(':popover-open')) setOpen(false)
    }

    panel.addEventListener('toggle', syncDismissal)
    if (!panel.matches(':popover-open')) panel.showPopover({ source: anchor })
    position()

    const resize = new ResizeObserver(position)
    resize.observe(anchor)
    if (panel.firstElementChild) resize.observe(panel.firstElementChild)
    const intersection = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && panel.matches(':popover-open')) panel.hidePopover()
    })
    intersection.observe(anchor)
    // Capture scrolls in editors as well as on the main page.
    function onScroll(event: Event) {
      if (event.target !== panel) position()
    }
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    window.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    viewport?.addEventListener('resize', position)
    return () => {
      panel.removeEventListener('toggle', syncDismissal)
      resize.disconnect()
      intersection.disconnect()
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
      viewport?.removeEventListener('resize', position)
    }
  }, [open, minWidth, maxWidth, maxHeight, centerIfClipped])

  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  return { trigger, popup, open, setOpen, close }
}
