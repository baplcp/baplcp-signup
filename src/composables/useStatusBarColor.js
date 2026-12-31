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

function parseHexColor(color) {
  const match = /^#([0-9a-f]{6})$/i.exec(color || '')
  if (!match) return null
  const value = parseInt(match[1], 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

// 導覽列捲動時由透明漸變成白色；狀態列用同樣的進度從頁面頂端顏色淡到白色。
export function fadeToDefaultTopColor(color, progress) {
  const from = parseHexColor(color)
  const to = parseHexColor(DEFAULT_TOP_COLOR)
  if (!from) return DEFAULT_TOP_COLOR
  const ratio = Math.max(0, Math.min(Number(progress) || 0, 1))
  const channels = from.map((channel, index) => Math.round(channel + (to[index] - channel) * ratio))
  return '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('')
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

  // 較新的 iOS 不看 theme-color，而是取貼齊畫面頂端的 fixed 元素底色
  //（Layout.vue 的 .status-bar-tint）；body 維持白底，底部工具列才不會跟著上色。
  document.documentElement.style.setProperty('--status-bar-color', resolved)
}
