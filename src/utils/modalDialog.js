import { nextTick } from 'vue'

const dialogs = new Map()
const inertBackground = new Set()
const focusable = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]'
let topDialog
let unlockPage
let touchOutside

export function captureDialogFocus() {
  if (typeof document === 'undefined') return []
  const active = document.activeElement
  const owner = [...dialogs.values()].find(dialog => dialog.content.contains(active))
  return [active, ...(owner?.returnFocus ?? [])]
}

export function activateDialog(dialog) {
  const { overlay } = dialog
  if (dialogs.size === 0) unlockPage = lockPage()
  if (!dialogs.has(overlay)) dialogs.set(overlay, dialog)
  const previousTop = topDialog
  syncDialogs()
  if (topDialog !== previousTop) focusDialog(topDialog)

  return () => {
    const closing = dialogs.get(overlay)
    if (!closing) return
    const wasTop = closing === topDialog
    dialogs.delete(overlay)
    overlay.inert = true
    if (dialogs.size === 0) unlockPage()
    syncDialogs()
    if (wasTop) restoreFocus(closing.returnFocus, topDialog)
  }
}

function syncDialogs() {
  // Body portals share a stacking context. Match their visual order, including z-index ties.
  const layers = [...dialogs.values()].map(dialog => ({
    dialog,
    zIndex: Number.parseInt(getComputedStyle(dialog.overlay).zIndex, 10) || 0,
  }))
  layers.sort((a, b) => {
    return a.zIndex - b.zIndex || (a.dialog.overlay.compareDocumentPosition(b.dialog.overlay) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  })
  topDialog = layers.at(-1)?.dialog
  for (const { dialog } of layers) dialog.overlay.inert = dialog !== topDialog
  syncBackground()
}

function syncBackground() {
  for (const element of inertBackground) {
    if (topDialog && element.parentElement === document.body) continue
    element.removeAttribute('inert')
    inertBackground.delete(element)
  }

  if (topDialog) {
    for (const element of document.body.children) {
      if (element.hasAttribute('data-accessible-dialog') || element.hasAttribute('inert')) continue
      element.setAttribute('inert', '')
      inertBackground.add(element)
    }
  }
}

function lockPage() {
  const { body, documentElement } = document
  const { overflow, paddingRight } = body.style
  const scrollbarWidth = window.innerWidth - documentElement.clientWidth
  if (scrollbarWidth > 0) {
    body.style.paddingRight = `${Number.parseFloat(getComputedStyle(body).paddingRight) + scrollbarWidth}px`
  }
  body.style.overflow = 'hidden'

  const observer = new MutationObserver(syncBackground)
  observer.observe(body, { childList: true })
  const listeners = new AbortController()
  const { signal } = listeners
  document.addEventListener('keydown', onKeyDown, { signal })
  document.addEventListener('focusin', onFocusIn, { signal })
  document.addEventListener('pointerdown', onPointerDown, { capture: true, signal })
  document.addEventListener('pointercancel', clearTouchOutside, { signal })
  document.addEventListener('click', onClick, { capture: true, signal })
  document.addEventListener('touchmove', onTouchMove, { passive: false, signal })

  return () => {
    observer.disconnect()
    listeners.abort()
    clearTouchOutside()
    body.style.overflow = overflow
    body.style.paddingRight = paddingRight
    unlockPage = undefined
  }
}

function tabbableElements(content) {
  return [...content.querySelectorAll(focusable)]
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert]') && element.getClientRects().length && getComputedStyle(element).visibility === 'visible')
    .sort((a, b) => (a.tabIndex || Infinity) - (b.tabIndex || Infinity))
}

function focus(element) {
  if (element?.isConnected && !element.closest('[inert]')) element.focus?.({ preventScroll: true })
}

function focusDialog(dialog) {
  if (dialog.content.contains(document.activeElement)) return
  focus(dialog.lastFocus)
  if (dialog.content.contains(document.activeElement)) return
  focus(tabbableElements(dialog.content)[0] ?? dialog.content)
}

function restoreFocus(targets, nextDialog) {
  nextTick(() => {
    if (topDialog !== nextDialog) return
    const active = document.activeElement
    if (nextDialog?.content.contains(active) || (!nextDialog && active !== document.body && !active?.closest('[inert]'))) return

    for (const target of targets) {
      if (nextDialog && !nextDialog.content.contains(target)) continue
      if (target === document.body) continue
      focus(target)
      if (document.activeElement === target) return
    }
    if (nextDialog) focusDialog(nextDialog)
  })
}

function onFocusIn(event) {
  if (topDialog.content.contains(event.target)) topDialog.lastFocus = event.target
  else focusDialog(topDialog)
}

function onKeyDown(event) {
  if (event.defaultPrevented || event.isComposing) return
  if (event.key === 'Escape') {
    event.preventDefault()
    if (!event.repeat) topDialog.dismiss('escape')
    return
  }
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return

  const { content } = topDialog
  const elements = tabbableElements(content)
  const edge = event.shiftKey ? elements[0] : elements.at(-1)
  if (edge && document.activeElement !== edge && elements.includes(document.activeElement)) return
  event.preventDefault()
  focus((event.shiftKey ? elements.at(-1) : elements[0]) ?? content)
}

function clearTouchOutside() {
  touchOutside = undefined
}

function onPointerDown(event) {
  clearTouchOutside()
  if (event.button !== 0 || event.ctrlKey || topDialog.content.contains(event.target)) return
  if (event.pointerType === 'touch') {
    touchOutside = topDialog
    return
  }
  event.preventDefault()
  topDialog.dismiss('outside')
}

function onClick(event) {
  const startedOutside = touchOutside === topDialog
  clearTouchOutside()
  if (startedOutside && event.detail && !topDialog.content.contains(event.target)) topDialog.dismiss('outside')
}

function onTouchMove(event) {
  if (!event.cancelable || event.touches.length !== 1) return
  // Keep the page still in iOS WebViews while allowing scroll areas inside the dialog.
  for (let element = event.target; element instanceof Element && topDialog.content.contains(element); element = element.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(element)
    if (/(auto|scroll)/.test(overflowX) && element.scrollWidth > element.clientWidth) return
    if (/(auto|scroll)/.test(overflowY) && element.scrollHeight > element.clientHeight) return
  }
  event.preventDefault()
}
