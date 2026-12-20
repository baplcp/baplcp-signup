// 單場限定版報名頁主題，以活動日期（台灣日期 YYYY-MM-DD）為 key。
// 與 supabase/functions/notify-registration-open 的 PICKUP_CARD_OVERRIDES 對應；活動結束後可隨時移除。
export const ACTIVITY_PAGE_THEMES = {
  '2026-12-27': {
    className: 'theme-xmas',
    heroTitle: '週日臨打報名🎄',
    heroCatImage: 'images/cat-xmas-2026.png',
    notice: { label: '🎄 Dress Code', text: '請穿著紅色或綠色上衣' },
  },
}

// 季打報名頁與已結束／尚未建立的場次維持原樣。
const THEMED_ACTIVITY_TYPES = new Set(['latest', 'pickup', 'upcoming'])

export function getActivityPageTheme(activityType, activityDate) {
  if (!THEMED_ACTIVITY_TYPES.has(activityType) || !activityDate) return null
  return ACTIVITY_PAGE_THEMES[activityDate] || null
}
