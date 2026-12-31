<script setup>
import { computed } from 'vue'
import ActivityAllDatesDialog from '~/components/activity/ActivityAllDatesDialog.vue'
import UiAlertDialog from '~/components/ui/UiAlertDialog.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiConfirmDialog from '~/components/ui/UiConfirmDialog.vue'
import ActivityMemberSection from '~/components/activity/ActivityMemberSection.vue'
import ActivityMemberSubList from '~/components/activity/ActivityMemberSubList.vue'
import ActivitySeasonPlanSheet from '~/components/activity/ActivitySeasonPlanSheet.vue'
import ActivitySignupSheet from '~/components/activity/ActivitySignupSheet.vue'
import ActivitySummaryCard from '~/components/activity/ActivitySummaryCard.vue'
import { useActiveActivityPage } from '~/composables/useActiveActivityPage'
import { usePageTopColor } from '~/composables/useStatusBarColor'

const { navigation, activity, summary, members, signup, dialogs, admin, elementRefs, actions } = useActiveActivityPage()
const { router } = navigation
const heroCatImage = computed(() => import.meta.env.BASE_URL + (activity.pageTheme?.heroCatImage || 'images/cat-hide.png'))

// 各種頁面狀態的頂端顏色：同時是 hero 漸層的起點與手機狀態列的底色。
const HERO_TOP_COLORS = {
  upcoming: '#1bc4bf',
  ended: '#7b82a8',
  pending: '#b9bdd6',
  season: '#c87416',
}
const THEME_TOP_COLORS = { 'theme-xmas': '#c4904d' }
const heroTopColor = computed(() => THEME_TOP_COLORS[activity.pageTheme?.className] || HERO_TOP_COLORS[activity.activityType] || '#5768ff')
usePageTopColor(() => {
  if (activity.activityNotFound || activity.activityLoadState === 'error') return '#e8e9f5'
  if (activity.isStale) return '#fff7df'
  return heroTopColor.value
})
</script>

<template>
  <div v-if="activity.activityNotFound" class="not-found-page">
    <div class="not-found-content">
      <p class="not-found-icon" aria-hidden="true">🏐</p>
      <h1 class="not-found-title">此球局已被移除</h1>
      <p class="not-found-desc">你開啟的球局連結已不存在，可能已被主揪刪除。</p>
      <button class="not-found-btn" type="button" @click="router.replace('/')">回到首頁</button>
    </div>
  </div>

  <div v-else-if="activity.activityLoadState === 'error'" class="not-found-page">
    <div class="not-found-content">
      <p class="not-found-icon" aria-hidden="true">⚠️</p>
      <h1 class="not-found-title">無法載入球局</h1>
      <p class="not-found-desc">目前無法取得球局資料，請確認網路後再試一次。</p>
      <button class="not-found-btn" type="button" @click="actions.loadActivityPage">重新載入</button>
    </div>
  </div>

  <main v-else class="active-activity-page" :class="activity.pageClasses" :style="{ '--page-top-color': heroTopColor }" @keydown.esc="actions.handleEscape">
    <div v-if="activity.isStale" class="activity-stale-notice" role="status">
      名單暫時未同步，畫面顯示最近一次資料。
      <button type="button" @click="actions.retryRefresh">重新整理</button>
    </div>
    <Teleport v-if="admin.isAdmin" to="#nav-extra">
      <button class="admin-mode-toggle" :class="{ 'is-active': admin.adminMode }" type="button" :aria-pressed="String(admin.adminMode)" @click="admin.adminMode = !admin.adminMode">
        <span class="admin-mode-dot"></span>
        管理
      </button>
    </Teleport>
    <section class="hero">
      <img v-if="activity.showHeroCat" class="hero-cat" :src="heroCatImage" alt="" aria-hidden="true" />
      <div class="hero-layout">
        <div class="hero-copy">
          <h1>{{ activity.heroTitle }}</h1>
        </div>
      </div>
    </section>

    <ActivitySummaryCard
      v-bind="summary.summaryCardProps"
      :is-loading="activity.isLoading"
      :is-admin="admin.isAdmin"
      :ac-enabled="admin.acEnabled"
      @update:ac-enabled="actions.updateAcEnabled"
      @view-dates="dialogs.showAllDatesDialog = true"
    />

    <p v-if="activity.pageTheme?.notice" class="theme-notice">
      <span class="theme-notice-label">{{ activity.pageTheme.notice.label }}</span>
      <span class="theme-notice-text">{{ activity.pageTheme.notice.text }}</span>
    </p>

    <ActivityMemberSection
      :tabs="members.segmentTabs"
      :active-segment="members.activeSegment"
      :members="members.filteredMemberList"
      :gender-counts="members.genderCounts"
      :bottom-spacing="members.memberBottomSpacing"
      :is-admin="admin.isAdmin"
      :admin-mode="admin.adminMode"
      :ac-enabled="admin.acEnabled"
      :ac-fee="admin.acFeePerSession"
      @change="actions.setSegmentTab"
      @remove="actions.handleRemoveRequest"
      @toggle-payment="actions.togglePayment"
    />
    <div v-if="activity.isLoading && members.filteredMemberList.length === 0" class="member-skeleton" aria-hidden="true">
      <div v-for="i in 7" :key="i" class="member-skeleton-row">
        <div class="skel skel-rank"></div>
        <div class="skel skel-avatar"></div>
        <div class="skel-text">
          <div class="skel skel-name"></div>
          <div class="skel skel-time"></div>
        </div>
      </div>
    </div>
    <p v-else-if="!activity.isLoading && members.filteredMemberList.length === 0" class="empty-member-hint">目前尚無報名資料</p>

    <ActivityMemberSubList v-if="members.showCancelledMemberList" :label="members.cancelledMemberListLabel" :members="members.cancelledMemberList" />

    <ActivityMemberSubList v-if="members.showLeaveMemberList" label="已請假" :members="members.leaveMemberList" />

    <div class="page-end-pad"></div>

    <div v-if="signup.showFooterCta" class="footer-bar">
      <div class="footer-fade"></div>
      <button
        :ref="elementRefs.heroCtaButton"
        class="cta"
        :class="{ 'cta-disabled': signup.ctaDisabled }"
        type="button"
        :disabled="signup.isSubmitting || signup.ctaDisabled"
        :aria-busy="signup.isSubmitting"
        @click="actions.handleCtaClick"
      >
        <span v-if="signup.isSubmitting" class="button-spinner" aria-hidden="true" />
        {{ signup.ctaLabel }}
      </button>
    </div>

    <ActivitySignupSheet
      :ref="elementRefs.signupSheetRef"
      :open="signup.signupOpen"
      :is-season-leave-mode="signup.isSeasonLeaveMode"
      :signup-state="signup.signupState"
      :signup-total="signup.signupTotal"
      :is-registration-open="signup.isRegistrationOpen"
      :is-submitting="signup.isSubmitting"
      :is-signup-changed="signup.isSignupChanged"
      :registration-countdown="signup.registrationCountdown"
      :show-guest-validation="signup.showGuestValidation"
      :is-admin="admin.isAdmin"
      :guest-limit="signup.guestLimit"
      @close="actions.setSignupOpen(false)"
      @adjust-count="actions.adjustSignupCount"
      @submit="actions.submitSignup"
    />

    <UiAlertDialog
      :open="dialogs.successDialog.open"
      :title="dialogs.successDialog.title"
      :copy="dialogs.successDialog.copy"
      :confirm-text="dialogs.successDialog.buttonText"
      :confirm-button-ref="elementRefs.successDialogButton"
      z-index="var(--layer-dialog)"
      :close-on-outside="false"
      @close="actions.closeSuccessDialog"
      @confirm="actions.handleDialogButtonClick"
    />

    <UiConfirmDialog
      :open="dialogs.removeDialog.open"
      title="確認移除成員？"
      :copy="`確定要將「${dialogs.removeDialog.member?.name ?? ''}」從名單中移除嗎？此操作無法復原。`"
      confirm-text="確認移除"
      tone="danger"
      z-index="calc(var(--layer-dialog) + 1)"
      :confirm-button-ref="elementRefs.removeConfirmButton"
      @cancel="actions.cancelRemove"
      @confirm="actions.confirmRemove"
    />

    <UiConfirmDialog
      :open="dialogs.leaveConfirmOpen"
      title="確定要請假嗎？"
      copy="你已將「我」的人數按到 0，送出報名後這場將會記為請假，名額會釋出給臨打。確定要繼續嗎？"
      confirm-text="確認請假"
      tone="warning"
      z-index="var(--layer-detail-dialog)"
      :confirm-button-ref="elementRefs.leaveConfirmButton"
      @cancel="actions.cancelLeaveConfirm"
      @confirm="actions.confirmLeaveConfirm"
    />

    <ActivitySeasonPlanSheet
      :open="dialogs.seasonPlanOpen"
      :plans="dialogs.seasonPlanOptions"
      :manage="dialogs.isSeasonPlanManageMode"
      @close="dialogs.seasonPlanOpen = false"
      @confirm="actions.handleSeasonPlanConfirm"
    />

    <UiDialog
      :open="dialogs.seasonCancelOpen"
      :title="`確認取消${dialogs.seasonCancelPlanLabel}報名？`"
      overlay-class="season-cancel-overlay bottom-sheet-overlay phone-container modal-frame"
      content-class="season-cancel-sheet bottom-sheet"
      @close="dialogs.seasonCancelOpen = false"
    >
      <p class="season-cancel-title">確認取消{{ dialogs.seasonCancelPlanLabel }}報名？</p>
      <p class="season-cancel-copy">取消後你將從{{ dialogs.seasonCancelPlanLabel }}名單中移除，名額將釋出給其他人。</p>
      <div class="season-cancel-actions">
        <button class="season-cancel-btn is-muted" type="button" @click="dialogs.seasonCancelOpen = false">保留報名</button>
        <button class="season-cancel-btn is-danger" type="button" @click="actions.confirmSeasonCancel">確認取消</button>
      </div>
    </UiDialog>

    <ActivityAllDatesDialog
      :open="dialogs.showAllDatesDialog"
      :dates="summary.activityDates"
      :session-count="summary.activitySessionCount"
      :quarter-count="summary.seasonQuarterSessionCount"
      @close="dialogs.showAllDatesDialog = false"
    />
  </main>
</template>

<style scoped>
.active-activity-page {
  height: 100%;
  background: linear-gradient(180deg, var(--page-top-color) 0%, #6373ff 7%, #7d8af9 13%, #c1c6f1 20%, #e8e9f5 27%, #fff 35%, #fff 100%);
}

.activity-stale-notice {
  padding: 0.75rem 1rem;
  background: #fff7df;
  color: #644a13;
  text-align: center;
  font-size: 0.875rem;
}

.activity-stale-notice button {
  margin-left: 0.5rem;
  color: inherit;
  font-weight: 700;
  text-decoration: underline;
}

.active-activity-page.hero-upcoming {
  background: linear-gradient(180deg, var(--page-top-color) 0%, #22cec9 7%, #3dd5d0 13%, #a8ebe9 20%, #ddf5f4 27%, #fff 35%, #fff 100%);
}

.active-activity-page.hero-ended {
  background: linear-gradient(180deg, var(--page-top-color) 0%, #8b91b8 7%, #9ea4c6 13%, #c9cbd8 20%, #e6e6ef 27%, #fff 35%, #fff 100%);
}

.active-activity-page.hero-pending {
  background: linear-gradient(180deg, var(--page-top-color) 0%, #c6c9df 7%, #d3d5e6 13%, #e4e5ef 20%, #f0f0f6 27%, #fff 35%, #fff 100%);
}

.active-activity-page.hero-season {
  background: linear-gradient(180deg, var(--page-top-color) 0%, #d4820f 7%, #e09a3a 13%, #f0bf78 20%, #fae1b8 27%, #fff 35%, #fff 100%);
}

/* 12/27 聖誕限定：沿用通知卡片的金色 #d5a262。 */
.active-activity-page.theme-xmas {
  background: linear-gradient(180deg, var(--page-top-color) 0%, #cc9a57 7%, #d5a262 13%, #e6c79d 20%, #f5e7d2 27%, #fff 35%, #fff 100%);
}

/* 飄雪：兩層雪花各自往下位移一個圖樣高度後循環，速度不同以製造遠近感。 */
.theme-xmas .hero::before,
.theme-xmas .hero::after {
  content: '';
  position: absolute;
  right: 0;
  left: 0;
  bottom: 0;
  background-repeat: repeat;
  pointer-events: none;
  will-change: transform;
}

.theme-xmas .hero::before {
  top: -160px;
  background-image:
    radial-gradient(circle at 30px 40px, rgba(255, 255, 255, 0.95) 0 3px, transparent 3.5px), radial-gradient(circle at 120px 110px, rgba(255, 255, 255, 0.9) 0 2.5px, transparent 3px),
    radial-gradient(circle at 170px 20px, rgba(255, 255, 255, 0.85) 0 2px, transparent 2.5px);
  background-size: 200px 160px;
  animation: xmas-snow-near 7s linear infinite;
}

.theme-xmas .hero::after {
  top: -110px;
  background-image:
    radial-gradient(circle at 20px 70px, rgba(255, 255, 255, 0.7) 0 1.5px, transparent 2px), radial-gradient(circle at 80px 20px, rgba(255, 255, 255, 0.6) 0 1.5px, transparent 2px),
    radial-gradient(circle at 115px 90px, rgba(255, 255, 255, 0.55) 0 1px, transparent 1.5px);
  background-size: 140px 110px;
  animation: xmas-snow-far 11s linear infinite;
}

@keyframes xmas-snow-near {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, 160px, 0);
  }
}

@keyframes xmas-snow-far {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, 110px, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .theme-xmas .hero::before,
  .theme-xmas .hero::after {
    animation: none;
  }
}

/* 聖誕貓圖含聖誕樹與圍巾、比例較寬：貼齊右側，並上移讓貓掌與禮物露在摘要卡片上緣。 */
.theme-xmas .hero-cat {
  right: 0;
  bottom: 80px;
  width: 176px;
}

.theme-xmas .cta:not(.cta-disabled) {
  background: #d5a262;
}

.theme-notice {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 12px 16px 0;
  padding: 10px 14px;
  border-radius: 12px;
  background: #fbf3e6;
  font-size: 14px;
  line-height: 1.4;
}

.theme-notice-label {
  flex: 0 0 auto;
  color: #8a6229;
  font-weight: 600;
}

.theme-notice-text {
  color: var(--neutral-700);
}

.hero {
  position: relative;
  background: transparent;
  padding: 78px 16px 92px;
  min-height: 219px;
  overflow: hidden;
}

.hero::after {
  content: '';
  position: absolute;
  inset: 0;
  background: none;
  pointer-events: none;
}

.hero-layout {
  position: relative;
  z-index: 1;
}

.hero-cat {
  position: absolute;
  right: 18px;
  bottom: 52px;
  width: 156px;
  height: auto;
  z-index: 1;
  pointer-events: none;
}

.hero-copy {
  position: relative;
  z-index: 2;
  color: #fff;
  padding-top: 0;
  transform: none;
  text-align: left;
}

.hero-copy h1 {
  margin: 0;
  font-size: 24px;
  line-height: 1.36;
  min-height: 1.36em;
  font-weight: 700;
  letter-spacing: 0.56px;
}

.page-end-pad {
  height: calc(100px + env(safe-area-inset-bottom));
}

.footer-bar {
  position: fixed;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  width: 100%;
  max-width: 24.375rem;
  z-index: 15;
  padding: 0 16px max(16px, env(safe-area-inset-bottom));
  background: transparent;
}

.footer-fade {
  position: absolute;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, #fff 50%, #fff 100%);
  bottom: 0;
  left: 0;
  width: 100%;
  height: 154px;
}

.cta {
  position: relative;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 53px;
  border-radius: 12px;
  background: #1bc4bf;
  color: #fff;
  font-size: 17px;
  font-weight: 500;
  box-shadow: none;
}

.cta-disabled {
  background: #d8dae5;
  color: #8f95b2;
  cursor: default;
}

.empty-member-hint {
  padding: 0 16px 80px;
  text-align: center;
  font-size: 14px;
  line-height: 1.5;
  color: #8f95b2;
}

.member-skeleton {
  padding: 0 16px 100px;
  display: flex;
  flex-direction: column;
}

.member-skeleton-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 2px;
}

.skel-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.skel {
  border-radius: 6px;
  background: linear-gradient(90deg, #eef0f6 25%, #e4e6ef 50%, #eef0f6 75%);
  background-size: 200% 100%;
  animation: skel-shimmer 1.4s ease infinite;
}

.skel-rank {
  width: 18px;
  height: 14px;
  flex: 0 0 auto;
  border-radius: 4px;
}

.skel-avatar {
  width: 42px;
  height: 42px;
  border-radius: 999px;
  flex: 0 0 auto;
}

.skel-name {
  height: 14px;
  width: 55%;
}

.skel-time {
  height: 12px;
  width: 35%;
}

@keyframes skel-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.not-found-page {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(180deg, #e8e9f5 0%, #fff 40%, #fff 100%);
  padding: 32px 24px;
}

.not-found-content {
  text-align: center;
  max-width: 280px;
}

.not-found-icon {
  font-size: 52px;
  margin: 0 0 20px;
  line-height: 1;
}

.not-found-title {
  margin: 0 0 12px;
  font-size: 20px;
  font-weight: 700;
  color: #101840;
  line-height: 1.4;
}

.not-found-desc {
  margin: 0 0 28px;
  font-size: 14px;
  line-height: 1.6;
  color: #696f8c;
}

.not-found-btn {
  width: 100%;
  min-height: 48px;
  border-radius: 12px;
  background: #5768ff;
  color: #fff;
  font-size: 16px;
  font-weight: 600;
}

@media (min-width: 768px) {
  .footer-bar {
    bottom: 24px;
    border-radius: 0 0 1.5rem 1.5rem;
    overflow: hidden;
  }
}
</style>

<style>
.admin-mode-toggle {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  border: 1.5px solid rgba(255, 255, 255, 0.45);
  background: transparent;
  color: rgba(255, 255, 255, 0.85);
  transition:
    background 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease;
}

.admin-mode-toggle.is-active {
  background: rgba(255, 255, 255, 0.18);
  border-color: rgba(255, 255, 255, 0.9);
  color: #fff;
}

.admin-mode-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.4);
  flex: 0 0 auto;
  transition: background 0.2s ease;
}

.admin-mode-toggle.is-active .admin-mode-dot {
  background: #1bc4bf;
}

.nav.is-scrolled .admin-mode-toggle {
  border-color: rgba(87, 104, 255, 0.35);
  color: #5768ff;
}

.nav.is-scrolled .admin-mode-toggle.is-active {
  background: rgba(87, 104, 255, 0.08);
  border-color: rgba(87, 104, 255, 0.6);
  color: #5768ff;
}

.nav.is-scrolled .admin-mode-dot {
  background: rgba(87, 104, 255, 0.3);
}

.nav.is-scrolled .admin-mode-toggle.is-active .admin-mode-dot {
  background: #1bc4bf;
}
</style>
