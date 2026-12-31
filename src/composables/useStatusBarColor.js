import { onActivated, onBeforeUnmount, onDeactivated, readonly, ref, toValue, watch } from 'vue'

// 手機狀態列（瀏海／時間那一列）的底色要跟頁面最頂端一致。
// 頁面用 usePageTopColor() 宣告自己的頂端顏色；沒宣告的頁面視為白底。
const DEFAULT_TOP_COLOR = '#ffffff'

const pageTopColor = ref(null)
let currentOwner = null

export const activePageTopColor = readonly(pageTopColor)

export function usePageTopColor(source) {
  const owner = Symbol('page-top-color')
  let isActive = true

  function claim() {
    if (!isActive) return
    currentOwner = owner
    pageTopColor.value = toValue(source) || null
  }

  function release() {
    // 換頁時新頁面會先宣告顏色，舊頁面才卸載；只有仍是擁有者時才清除。
    if (currentOwner !== owner) return
    currentOwner = null
    pageTopColor.value = null
  }

  watch(() => toValue(source), claim, { immediate: true })
  onActivated(() => {
    isActive = true
    claim()
  })
  onDeactivated(() => {
    isActive = false
    release()
  })
  onBeforeUnmount(release)
}

export function applyStatusBarColor(color) {
  const resolved = color || DEFAULT_TOP_COLOR

  let meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.appendChild(meta)
  }
  meta.content = resolved

  // 較新的 iOS 不看 theme-color，而是取 body 底色（見 base.css）。
  document.documentElement.style.setProperty('--status-bar-color', resolved)
}
