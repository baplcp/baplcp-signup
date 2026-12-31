import { createRouter, createWebHashHistory, START_LOCATION } from 'vue-router'
import Home from '~/views/home/index.vue'
import { getLatestActivitySession } from '~/services/activityService'
import { useLiffStore } from '~/stores/liff'

const publicRoutes = [
  {
    path: '/',
    name: 'home',
    component: Home,
  },
  {
    // 主畫面圖示的固定入口：每次開啟都導到最近一場球局，沒有場次或查詢失敗就到球局列表。
    path: '/latest',
    name: 'latest-activity',
    component: Home,
    beforeEnter: async () => {
      try {
        const session = await getLatestActivitySession()
        if (session) {
          return { name: 'activity', params: { id: session.season_id, activityDateId: session.activity_date_id }, query: { type: 'latest' }, replace: true }
        }
      } catch (error) {
        console.warn('Unable to load the latest activity', error)
      }
      return { name: 'activities', replace: true }
    },
  },
  {
    path: '/activities',
    name: 'activities',
    component: () => import('~/views/activities/index.vue'),
    meta: { header: 'simple' },
  },
  {
    path: '/activities/:id/:activityDateId?',
    name: 'activity',
    component: () => import('~/views/activities/[id].vue'),
    // 相容舊的季打連結；季打頁必須走專用路由與資料查詢。
    beforeEnter: to => {
      if (to.query.type !== 'season') return true

      const { type, ...query } = to.query
      return { name: 'season', params: { id: to.params.id }, query }
    },
  },
  {
    path: '/seasons',
    name: 'seasons',
    component: () => import('~/views/seasons/index.vue'),
    meta: { header: 'simple' },
  },
  {
    path: '/seasons/:id',
    name: 'season',
    component: () => import('~/views/activities/[id].vue'),
    meta: { activityPageMode: 'season' },
  },
  {
    path: '/records',
    name: 'my-records',
    component: () => import('~/views/records/index.vue'),
    meta: { header: 'simple' },
  },
]

const adminRoutes = [
  {
    path: '/admin/members',
    name: 'admin-members',
    component: () => import('~/views/admin/members/index.vue'),
    meta: { requiresOrganizer: true, header: 'simple' },
  },
  {
    path: '/admin/activities',
    name: 'admin-activities',
    component: () => import('~/views/admin/activities/index.vue'),
    meta: { requiresOrganizer: true, header: 'simple' },
  },
  {
    path: '/admin/activities/new',
    name: 'admin-activity-create',
    component: () => import('~/views/admin/activities/form.vue'),
    meta: { requiresOrganizer: true, header: 'none' },
  },
  {
    path: '/admin/activities/:id/edit',
    name: 'admin-activity-edit',
    component: () => import('~/views/admin/activities/form.vue'),
    meta: { requiresOrganizer: true, header: 'none' },
  },
  {
    path: '/admin/seasons/refunds',
    name: 'admin-season-refunds',
    component: () => import('~/views/admin/seasons/refunds/index.vue'),
    meta: { requiresOrganizer: true, header: 'simple' },
  },
  {
    path: '/admin/seasons/refunds/:id',
    name: 'admin-season-refund',
    component: () => import('~/views/admin/seasons/refunds/[id].vue'),
    meta: { requiresOrganizer: true, header: 'simple' },
  },
]

const fallbackRoute = {
  path: '/:pathMatch(.*)*',
  redirect: { name: 'home' },
}

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [...publicRoutes, ...adminRoutes, fallbackRoute],
})

const inAppOrigins = new WeakMap()

function getRouteFallback(path) {
  return typeof path === 'string' && path.startsWith('/') ? path : '/'
}

router.beforeEach(async (to, from) => {
  if (to.meta.requiresOrganizer) {
    const liffStore = useLiffStore()
    await liffStore.ensureMemberProfile()
    if (liffStore.role !== 'organizer') return { name: 'home' }
  }

  if (from === START_LOCATION) return
  inAppOrigins.set(to, getRouteFallback(history.state?.__inAppFrom))
})

router.afterEach((to, from, failure) => {
  if (failure || from === START_LOCATION) return

  if (history.state?.__skipInAppFromUpdate) {
    const { __skipInAppFromUpdate, ...state } = history.state
    history.replaceState(state, '')
    return
  }

  history.replaceState(
    {
      ...history.state,
      __inAppFrom: from.fullPath,
      __inAppFallbackFrom: inAppOrigins.get(to) ?? '/',
    },
    ''
  )
})

export default router
