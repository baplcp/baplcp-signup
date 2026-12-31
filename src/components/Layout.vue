<script setup>
import { ref, computed, nextTick, watch, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useLiffStore } from '~/stores/liff'
import UiDialog from '~/components/ui/UiDialog.vue'
import PushNotificationDialog from '~/components/notifications/PushNotificationDialog.vue'
import { consumePushSetupRequest } from '~/utils/pushSupport'
import { activePageTopColor, applyStatusBarColor, fadeToDefaultTopColor } from '~/composables/useStatusBarColor'

const route = useRoute()
const router = useRouter()
const liffStore = useLiffStore()
const scrollBox = useTemplateRef('scrollBox')
const approvalNotice = useTemplateRef('approvalNotice')
const activityListScrollPositions = new Map()

const isIndexPage = computed(() => route.name === 'home')
const isMenuOpen = ref(false)
const isAwaitingAuth = computed(() => !liffStore.initialized || (liffStore.userId && !liffStore.memberProfileInitialized))
const isLoginRequired = computed(() => liffStore.initialized && !liffStore.userId)
const isProfileError = computed(() => liffStore.userId && liffStore.memberProfileInitialized && liffStore.memberProfileError)
const isApprovalPending = computed(() => liffStore.userId && liffStore.memberProfileInitialized && !liffStore.memberProfileError && liffStore.gender !== null && !liffStore.approvedAt)

const ROLE_CONFIG = {
  organizer: { label: '偉大的主揪', modifier: 'is-organizer' },
  engineer: { label: '苦命的工程師', modifier: 'is-engineer' },
  member: { label: '一般會員', modifier: 'is-member' },
}
const defaultAvatar = import.meta.env.BASE_URL + 'images/cookie.png'
const roleConfig = computed(() => ROLE_CONFIG[liffStore.role] ?? ROLE_CONFIG.member)
const isOrganizer = computed(() => liffStore.role === 'organizer')
const hasPendingApprovals = computed(() => isOrganizer.value && liffStore.pendingApprovalCount > 0)
const navScrollProgress = ref(0)

const headerMode = computed(() => route.meta.header ?? 'default')
const isShowHeader = computed(() => headerMode.value !== 'none')
const isShowSimpleHeader = computed(() => headerMode.value === 'simple')
const navBackgroundOpacity = computed(() => navScrollProgress.value * 0.94)
const isNavScrolled = computed(() => navScrollProgress.value > 0.55)
const navStyle = computed(() => ({
  '--nav-progress': String(navScrollProgress.value),
  '--nav-bg-opacity': String(navBackgroundOpacity.value),
}))

// 狀態列底色跟著畫面最頂端：預設導覽列是透明的，露出頁面頂端顏色；捲動時與導覽列一起淡成白色。
const statusBarColor = computed(() => {
  if (headerMode.value !== 'default' || !activePageTopColor.value) return null
  // 取到 5% 一階，避免每個捲動事件都重設顏色。
  const progress = Math.round(navScrollProgress.value * 20) / 20
  return fadeToDefaultTopColor(activePageTopColor.value, progress)
})
watch(statusBarColor, applyStatusBarColor, { immediate: true })

function setNavScrollProgress(progress) {
  navScrollProgress.value = Math.max(0, Math.min(Number(progress) || 0, 1))
}

const NAV_FADE_DISTANCE = 120
function handleScroll(event) {
  setNavScrollProgress(event.currentTarget.scrollTop / NAV_FADE_DISTANCE)
}

function resetNavScrollState() {
  navScrollProgress.value = 0
}

function toggleMenu() {
  isMenuOpen.value = !isMenuOpen.value
}

function closeMenu() {
  isMenuOpen.value = false
}

const isPushDialogOpen = ref(false)
function openPushDialog() {
  closeMenu()
  isPushDialogOpen.value = true
}

// 剛從 LINE 跳到外部瀏覽器，或第一次從主畫面圖示開啟時，登入後直接帶出通知設定。
watch(
  () => Boolean(liffStore.userId && liffStore.memberProfileInitialized && !liffStore.memberProfileError && !isApprovalPending.value),
  ready => {
    if (ready && consumePushSetupRequest()) isPushDialogOpen.value = true
  },
  { immediate: true }
)

function requestLineLogin() {
  closeMenu()
  liffStore.login()
}

function goBack() {
  const state = window.history.state
  const from = state?.__inAppFrom
  const fallbackFrom = state?.__inAppFallbackFrom

  if (typeof from === 'string' && from.startsWith('/')) {
    const destination = router.resolve(from)
    router.replace({
      path: destination.path,
      query: destination.query,
      hash: destination.hash,
      state: {
        __inAppFrom: typeof fallbackFrom === 'string' && fallbackFrom.startsWith('/') ? fallbackFrom : '/',
        __inAppFallbackFrom: '/',
        __skipInAppFromUpdate: true,
      },
    })
  } else {
    router.replace({ name: 'home' })
  }
}

watch(
  () => route.fullPath,
  async (toPath, fromPath) => {
    closeMenu()
    resetNavScrollState()

    if (fromPath === '/activities' || fromPath?.startsWith('/activities?')) {
      activityListScrollPositions.set(fromPath, scrollBox.value?.scrollTop ?? 0)
    }

    const isReturningToActivityList = route.name === 'activities' && fromPath?.startsWith('/activities/')
    if (!isReturningToActivityList) {
      scrollBox.value?.scrollTo(0, 0)
      return
    }

    await nextTick()
    if (route.fullPath !== toPath) return

    const scrollTop = activityListScrollPositions.get(toPath) ?? 0
    scrollBox.value?.scrollTo(0, scrollTop)
    setNavScrollProgress(scrollTop / NAV_FADE_DISTANCE)
  }
)

watch(isApprovalPending, async pending => {
  if (!pending) return
  closeMenu()
  await nextTick()
  approvalNotice.value?.focus()
})
</script>

<template>
  <div ref="scrollBox" @scroll.passive="handleScroll" class="layout phone-container" :class="{ 'is-approval-pending': isApprovalPending }">
    <div class="status-bar-tint" aria-hidden="true"></div>
    <header v-if="isShowSimpleHeader" class="simple-header" :inert="isApprovalPending">
      <button @click="goBack" class="icon-button" id="back-button" type="button" aria-label="返回上一頁">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15 6L9 12L15 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <RouterLink v-if="isOrganizer && route.name === 'activities'" class="manage-link" :to="{ name: 'admin-activities' }">管理</RouterLink>
    </header>
    <header v-else-if="isShowHeader" class="nav" :class="{ 'is-scrolled': isNavScrolled }" :style="navStyle" :inert="isApprovalPending">
      <button v-if="!isIndexPage" class="back-btn" type="button" aria-label="返回上一頁" @click="goBack">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M15 6L9 12L15 18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <RouterLink :to="{ name: 'home' }" class="brand" aria-label="回到首頁 BAPLCP" />
      <span id="nav-extra"></span>
      <button
        @click="toggleMenu"
        class="menu-btn"
        type="button"
        :aria-label="(isMenuOpen ? '關閉選單' : '開啟選單') + (hasPendingApprovals ? '，有會員待審核' : '')"
        aria-haspopup="dialog"
        :aria-expanded="isMenuOpen"
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4.5 7H19.5M4.5 12H19.5M4.5 17H19.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <span v-if="hasPendingApprovals" class="notice-dot" aria-hidden="true"></span>
      </button>

      <UiDialog
        :open="isMenuOpen"
        :unmount-on-hide="true"
        title="選單"
        overlay-class="menu-overlay phone-container modal-frame"
        content-class="side-menu"
        z-index="var(--layer-menu)"
        @close="closeMenu"
      >
        <div class="drawer-profile">
          <img v-if="liffStore.userId" class="drawer-avatar" :src="liffStore.pictureUrl || defaultAvatar" alt="" />
          <span v-else class="drawer-avatar drawer-avatar--guest" aria-hidden="true">
            <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
              <circle cx="32" cy="32" fill="#edeff5" r="31" />
              <g fill="#c1c7e0">
                <path d="m56.877 50.4748a31.0647 31.0647 0 0 0 -49.7651-.0156 30.9669 30.9669 0 0 0 49.7651.0156z" />
                <circle cx="32" cy="22" r="12" />
              </g>
            </svg>
          </span>
          <div class="drawer-user-stack">
            <p class="drawer-user" id="drawer-user-name">{{ liffStore.displayName || '訪客' }}</p>
            <span v-if="!liffStore.userId" class="drawer-role is-guest">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="8" r="3.5" stroke="currentColor" stroke-width="1.8" />
                <path d="M4.5 19.5C4.5 16.186 7.686 13.5 12 13.5C16.314 13.5 19.5 16.186 19.5 19.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
              <span>請先登入</span>
            </span>
            <span v-if="liffStore.isSeason" class="drawer-role is-season">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.8" />
                <path d="M12 4C12 4 9 7 9 12C9 17 12 20 12 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                <path d="M12 4C12 4 15 7 15 12C15 17 12 20 12 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                <path d="M4 12H20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
              </svg>
              <span>黃金季打</span>
            </span>
            <span v-else class="drawer-role" :class="roleConfig.modifier">
              <svg v-if="liffStore.role === 'organizer'" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4.5 19H19.5V21H4.5V19Z" fill="currentColor" />
                <path d="M5.5 17L4 7.5L8.5 11L12 5L15.5 11L20 7.5L18.5 17H5.5Z" fill="currentColor" />
              </svg>
              <svg v-else-if="liffStore.role === 'engineer'" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M8 6L2 12L8 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M16 6L22 12L16 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              <svg v-else viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="8" r="3.5" stroke="currentColor" stroke-width="1.8" />
                <path d="M4.5 19.5C4.5 16.186 7.686 13.5 12 13.5C16.314 13.5 19.5 16.186 19.5 19.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
              </svg>
              <span>{{ roleConfig.label }}</span>
            </span>
          </div>
          <button @click="closeMenu" class="drawer-close" type="button" data-menu-close aria-label="關閉選單">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true">
              <path d="M7 7L17 17M17 7L7 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </button>
        </div>
        <div class="drawer-content">
          <section class="drawer-section" aria-labelledby="drawer-common-title">
            <h2 class="drawer-section-title" id="drawer-common-title">常用功能</h2>
            <nav class="drawer-list" aria-label="常用功能">
              <RouterLink @click="closeMenu" class="drawer-link" :to="{ name: 'home' }">
                <span class="drawer-icon"><img src="/images/icon-home.png" alt="" /></span>
                <span>首頁</span>
              </RouterLink>
              <RouterLink @click="closeMenu" class="drawer-link" :to="{ name: 'activities' }">
                <span class="drawer-icon"><img src="/images/Registration list.png" alt="" /></span>
                <span>球局列表</span>
              </RouterLink>
              <RouterLink @click="closeMenu" class="drawer-link" :to="{ name: 'seasons' }">
                <span class="drawer-icon"><img src="/images/ball.png" alt="" /></span>
                <span>季打報名</span>
              </RouterLink>
              <a class="drawer-link" href="https://www.youtube.com/@okayder" target="_blank" rel="noreferrer">
                <span class="drawer-icon"><img src="/images/icon-video.png" alt="" /></span>
                <span>打球影片</span>
              </a>
              <a class="drawer-link" href="https://store.line.me/stickershop/product/30532466/" target="_blank" rel="noreferrer">
                <span class="drawer-icon is-warm"><img src="/images/icon-donate.png" alt="" /></span>
                <span>贊助胖貓貓</span>
              </a>
              <button v-if="liffStore.userId" class="drawer-link drawer-link--button" type="button" @click="openPushDialog">
                <span class="drawer-icon is-warm"><img src="/images/icon-bell.png" alt="" /></span>
                <span>推播通知</span>
              </button>
            </nav>
          </section>
          <section v-if="isOrganizer" class="drawer-section" aria-labelledby="drawer-admin-title">
            <h2 class="drawer-section-title drawer-section-title--admin" id="drawer-admin-title">管理員專區</h2>
            <nav class="drawer-list" aria-label="管理員專區">
              <RouterLink @click="closeMenu" class="drawer-link" :to="{ name: 'admin-season-refunds' }">
                <span class="drawer-icon is-refund">
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" width="20" height="20">
                    <path d="M3 12C3 7.029 7.029 3 12 3C14.485 3 16.745 3.99 18.414 5.586" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                    <path d="M21 12C21 16.971 16.971 21 12 21C9.515 21 7.255 20.01 5.586 18.414" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                    <path d="M18 2L18.414 5.586L15 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="M6 22L5.586 18.414L9 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    <path d="M9 12H15M12 9V15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                  </svg>
                </span>
                <span>季打退費</span>
              </RouterLink>
              <RouterLink @click="closeMenu" class="drawer-link" :to="{ name: 'admin-members' }">
                <span class="drawer-icon-wrap">
                  <span class="drawer-icon is-refund" aria-hidden="true">✓</span>
                  <span v-if="hasPendingApprovals" class="notice-dot" aria-hidden="true"></span>
                </span>
                <span>會員審核</span>
                <span v-if="hasPendingApprovals" class="visually-hidden">（{{ liffStore.pendingApprovalCount }} 位待審核）</span>
              </RouterLink>
            </nav>
          </section>
        </div>
        <div class="drawer-footer">
          <RouterLink v-if="isOrganizer" @click="closeMenu" class="drawer-create-button" :to="{ name: 'admin-activity-create' }">建立新球局</RouterLink>
        </div>
      </UiDialog>
    </header>

    <PushNotificationDialog :open="isPushDialogOpen" @close="isPushDialogOpen = false" />

    <div v-if="isAwaitingAuth" class="auth-wall" aria-live="polite">
      <div class="auth-wall__card">
        <div class="auth-wall__icon" aria-hidden="true">
          <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" fill="none">
            <rect width="64" height="64" rx="16" fill="#06C755" />
            <path
              d="M32 12C21.51 12 13 19.16 13 28C13 35.56 18.97 41.87 27.16 43.6C27.72 43.72 28.08 44.26 27.96 44.82L27.05 49.16C26.91 49.84 27.57 50.39 28.2 50.1C37.35 45.93 51 37.59 51 28C51 19.16 42.49 12 32 12Z"
              fill="white"
            />
          </svg>
        </div>
        <h1 class="auth-wall__title">正在確認登入狀態</h1>
        <p class="auth-wall__body">請稍候</p>
      </div>
    </div>

    <div v-else-if="isLoginRequired" class="auth-wall" aria-live="assertive" role="alert">
      <div class="auth-wall__card">
        <div class="auth-wall__icon" aria-hidden="true">
          <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" fill="none">
            <rect width="64" height="64" rx="16" fill="#06C755" />
            <path
              d="M32 12C21.51 12 13 19.16 13 28C13 35.56 18.97 41.87 27.16 43.6C27.72 43.72 28.08 44.26 27.96 44.82L27.05 49.16C26.91 49.84 27.57 50.39 28.2 50.1C37.35 45.93 51 37.59 51 28C51 19.16 42.49 12 32 12Z"
              fill="white"
            />
          </svg>
        </div>
        <h1 class="auth-wall__title">請先登入 LINE</h1>
        <p class="auth-wall__body">
          登入後即可查看球局<br />
          並完成報名與名單確認
        </p>
        <button class="auth-wall__button" type="button" @click="requestLineLogin">以 LINE 登入</button>
      </div>
    </div>

    <div v-else-if="isProfileError" class="auth-wall" role="alert">
      <div class="auth-wall__card">
        <h1 class="auth-wall__title">無法確認會員資格</h1>
        <p class="auth-wall__body">請確認網路後再試一次。</p>
        <button class="auth-wall__button" type="button" @click="liffStore.retryMemberProfile()">重新確認</button>
      </div>
    </div>

    <div v-else class="app-page" :inert="isApprovalPending">
      <slot />
    </div>

    <div v-if="isApprovalPending" ref="approvalNotice" class="approval-overlay phone-container modal-frame" role="alertdialog" aria-modal="true" aria-labelledby="approval-title" tabindex="-1">
      <div class="approval-card">
        <span class="approval-icon" aria-hidden="true">✓</span>
        <h1 id="approval-title">申請已成功送出，請等待管理員審核</h1>
      </div>
    </div>
  </div>
</template>

<style>
.layout {
  height: 100vh;
  height: 100dvh;
  box-shadow: 0 24px 60px rgba(71, 82, 163, 0.18);
  background: var(--surface);
  -webkit-overflow-scrolling: touch;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: none;
  overflow-anchor: none;
  overscroll-behavior-y: none;
}

.layout::-webkit-scrollbar {
  display: none;
}

.layout.is-approval-pending {
  overflow: hidden;
}

.app-page {
  height: 100%;
}

/* iOS 26 Safari 取貼齊畫面頂端的 fixed 元素底色為狀態列上色；底部沒有對應元素，就用 body 的白底。 */
.status-bar-tint {
  display: none;
}

@media (max-width: 767.98px) {
  .status-bar-tint {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: calc(var(--layer-navigation) + 1);
    display: block;
    height: max(12px, env(safe-area-inset-top));
    background: var(--status-bar-color, var(--surface));
    pointer-events: none;
  }
}

.approval-overlay {
  position: fixed;
  z-index: var(--layer-dialog);
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--overlay-40);
  touch-action: none;
  outline: none;
}

.approval-card {
  width: min(100%, 310px);
  padding: 32px 24px;
  border: 1px solid rgba(255, 255, 255, 0.86);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: 0 20px 48px rgba(16, 24, 64, 0.14);
  text-align: center;
}

.approval-icon {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  margin: 0 auto 20px;
  border-radius: 50%;
  background: var(--primary-100);
  color: var(--primary-700);
  font-size: 24px;
  font-weight: 700;
}

.approval-card h1 {
  margin: 0;
  color: var(--text);
  font-size: 20px;
  font-weight: 600;
  line-height: 1.5;
}

.nav {
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  z-index: var(--layer-navigation);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px var(--page-inline-space);
  min-height: var(--nav-height);
  margin-bottom: calc(var(--nav-height) * -1);
  background: rgba(255, 255, 255, var(--nav-bg-opacity, 0));
  backdrop-filter: blur(calc(var(--nav-progress, 0) * 14px));
  -webkit-backdrop-filter: blur(calc(var(--nav-progress, 0) * 14px));
  box-shadow: 0 1px 0 rgba(16, 24, 64, calc(var(--nav-progress, 0) * 0.08));
  transition: filter 0.25s ease;
}

.nav.is-scrolled .back-btn {
  color: var(--primary-700);
}

.simple-header {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 60px;
  padding: 12px var(--page-inline-space);
  background: rgba(255, 255, 255, 0.96);
  border-bottom: 1px solid rgba(16, 24, 64, 0.06);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

.simple-header .icon-button {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  color: #667095;
  flex: 0 0 auto;
}

.manage-link {
  margin-left: auto;
  font-size: 16px;
  line-height: 1.4;
  font-weight: 400;
  color: var(--primary-700);
  text-decoration: none;
}

.brand {
  width: 65px;
  height: 22px;
  background: url('/images/logo-white.svg') center/contain no-repeat;
  flex: 0 0 auto;
  margin-right: auto;
  transition: filter 0.25s ease;
}

.menu-btn {
  position: relative;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
}

.menu-btn svg {
  width: 24px;
  height: 24px;
  color: var(--neutral-0);
  transition: filter 0.25s ease;
}

.notice-dot {
  position: absolute;
  top: -2px;
  right: -2px;
  width: 10px;
  height: 10px;
  border: 2px solid var(--neutral-0);
  border-radius: 50%;
  background: var(--danger-500);
  pointer-events: none;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.drawer-icon-wrap {
  position: relative;
  display: grid;
  flex: 0 0 auto;
}

.nav.is-scrolled {
  background: rgba(255, 255, 255, var(--nav-bg-opacity, 0.94));
}

.nav.is-scrolled .brand {
  background-image: url('/images/logo-purple.svg');
  filter: none;
}

.nav.is-scrolled .menu-btn svg {
  filter: var(--brand-purple-filter);
}

.drawer-link.is-pending {
  opacity: 0.4;
  pointer-events: none;
  cursor: default;
}

.menu-overlay {
  position: fixed;
  overflow: hidden;
  background: transparent;
  pointer-events: none;
  animation: menu-overlay-close 0.32s ease both;
}

.menu-overlay.is-open {
  background: var(--overlay-40);
  pointer-events: auto;
  animation: menu-overlay-open 0.28s ease both;
}

.side-menu {
  position: absolute;
  top: 0;
  right: 0;
  width: min(329px, calc(100% - 61px));
  height: 100%;
  padding: 32px 0;
  background: var(--neutral-0);
  color: var(--text);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transform: translateX(100%);
  animation: menu-slide-out 0.32s ease both;
}

.side-menu::-webkit-scrollbar {
  display: none;
}

.menu-overlay.is-open .side-menu {
  transform: translateX(0);
  animation: menu-slide-in 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes menu-overlay-open {
  from {
    background-color: transparent;
  }
  to {
    background-color: var(--overlay-40);
  }
}

@keyframes menu-overlay-close {
  from {
    background-color: var(--overlay-40);
  }
  to {
    background-color: transparent;
  }
}

@keyframes menu-slide-in {
  from {
    transform: translateX(100%);
  }
  to {
    transform: translateX(0);
  }
}

@keyframes menu-slide-out {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(100%);
  }
}

.drawer-profile {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 16px 28px;
}

.drawer-avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  object-fit: cover;
  flex: 0 0 auto;
}

.drawer-avatar--guest svg {
  width: 64px;
  height: 64px;
  display: block;
}

.drawer-user-stack {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 4px;
}

.drawer-user {
  margin: 0;
  font-size: 20px;
  line-height: 1.25;
  font-weight: 500;
  color: var(--text);
}

.drawer-role {
  width: max-content;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.4;
  font-weight: 400;
  white-space: nowrap;
  border: 1px solid rgba(143, 149, 178, 0.3);
  background: rgba(237, 239, 245, 0.4);
  color: var(--muted-soft);
}

.drawer-role svg {
  display: block;
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
}

.drawer-role.is-organizer {
  border-color: rgba(217, 141, 53, 0.3);
  background: rgba(248, 222, 183, 0.2);
  color: #c79051;
}

.drawer-role.is-engineer {
  border-color: rgba(87, 104, 255, 0.25);
  background: rgba(168, 177, 244, 0.15);
  color: var(--primary-700);
}

.drawer-role.is-guest {
  border-color: rgba(143, 149, 178, 0.25);
  background: rgba(237, 239, 245, 0.5);
  color: #a8b1cc;
}

.drawer-role.is-season {
  border-color: rgba(27, 196, 191, 0.3);
  background: rgba(27, 196, 191, 0.08);
  color: #0e9b97;
}

.drawer-close {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  color: var(--neutral-700);
  align-self: flex-start;
  margin-top: 0;
  flex: 0 0 auto;
}

.drawer-content {
  display: grid;
  gap: 23px;
  flex: 1;
  padding-bottom: 32px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  overscroll-behavior-y: none;
}

.drawer-content::-webkit-scrollbar {
  display: none;
}

.drawer-section {
  padding: 0 32px 0 16px;
}

.drawer-section-title {
  margin: 0 0 16px;
  font-size: 16px;
  line-height: 1.4;
  font-weight: 400;
  color: var(--muted-soft);
}

.drawer-list {
  display: grid;
  gap: 20px;
}

.drawer-link {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 36px;
  color: var(--text);
  text-decoration: none;
  font-size: 16px;
  line-height: 1.4;
}

.drawer-link--button {
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
  font-family: inherit;
  text-align: left;
}

.drawer-icon {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  background: #a8b1f4;
  color: var(--muted-soft);
  overflow: hidden;
}

.drawer-icon img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}

.drawer-icon.is-warm {
  background: #f2b57c;
}

.drawer-icon.is-muted {
  background: #edeff5;
}

.drawer-icon.is-refund {
  background: #f8deb7;
  color: #c79051;
}

.drawer-section-title--admin {
  color: #c79051;
}

.drawer-footer {
  flex-shrink: 0;
  padding: 16px 16px 0;
}

.drawer-create-button {
  width: 100%;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 12px;
  background: var(--secondary-500);
  color: var(--neutral-0);
  text-decoration: none;
  font-size: 17px;
  line-height: 1.25;
  font-weight: 500;
}

.back-btn {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  color: var(--neutral-0);
  flex: 0 0 auto;
  transition: color 0.25s ease;
}

.auth-wall {
  position: absolute;
  inset: 0;
  z-index: var(--layer-floating);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--surface);
}

.auth-wall__card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  text-align: center;
  max-width: 280px;
}

.auth-wall__icon {
  width: 72px;
  height: 72px;
  flex: 0 0 auto;
}

.auth-wall__icon svg {
  width: 72px;
  height: 72px;
  display: block;
}

.auth-wall__title {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--text);
}

.auth-wall__body {
  margin: 0;
  font-size: 15px;
  line-height: 1.7;
  color: var(--muted-soft);
}

.auth-wall__button {
  width: 100%;
  min-height: 48px;
  border-radius: 12px;
  background: #06c755;
  color: var(--neutral-0);
  font-size: 16px;
  line-height: 1.4;
  font-weight: 600;
}

@media (max-width: 380px) {
  .side-menu {
    width: 84vw;
  }

  .drawer-section {
    padding-right: 24px;
  }
}

@media (min-width: 768px) {
  .layout {
    height: calc(100vh - 48px);
    height: calc(100dvh - 48px);
    border-radius: 24px;
  }
}
</style>
