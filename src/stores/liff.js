import liff from '@line/liff'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { LIFF_ID, SUPABASE_URL } from '~/config/env'
import { isLocalDevProject, LOCAL_DEV_LOGIN, LOCAL_DEV_USER_ID } from '../../supabase/functions/_shared/local-dev-project.ts'
import { syncMemberProfile, updateMemberGender } from '~/services/memberProfileService'
import { supabase } from '~/utils/supabase'
import { consumeOAuthCallback, hasLineOAuthCallback, LINE_OAUTH_REDIRECT_URI } from '~/utils/lineOAuth'

const EXTERNAL_OAUTH_SESSION_KEY = 'line-oauth-session'
const EXTERNAL_OAUTH_SESSION_SKEW_MS = 60 * 1000
const AUTO_RELOGIN_AT_KEY = 'line-auto-relogin-at'
const AUTO_RELOGIN_COOLDOWN_MS = 2 * 60 * 1000
const isLocalDevelopment = () => import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(window.location.hostname)

export const useLiffStore = defineStore('liff', () => {
  let initializationPromise = null
  let memberProfilePromise = null
  const initialized = ref(false)
  const userId = ref(null)
  const displayName = ref(null)
  const pictureUrl = ref(null)
  const lineAccessToken = ref(null)
  const role = ref('member')
  const gender = ref(null)
  const approvedAt = ref(null)
  const memberProfileError = ref(false)
  const memberProfileAuthFailed = ref(false)
  const isSeason = ref(false)
  const participationCount = ref(null)
  const pendingApprovalCount = ref(0)
  const memberProfileInitialized = ref(false)
  const pendingRedirect = ref(null)

  function readExternalOAuthSession() {
    try {
      const rawSession = sessionStorage.getItem(EXTERNAL_OAUTH_SESSION_KEY)
      if (!rawSession) return null

      const session = JSON.parse(rawSession)
      const isValidSession =
        session &&
        typeof session.userId === 'string' &&
        typeof session.displayName === 'string' &&
        typeof session.accessToken === 'string' &&
        typeof session.expiresAt === 'number' &&
        session.expiresAt > Date.now() + EXTERNAL_OAUTH_SESSION_SKEW_MS

      if (isValidSession) return session
    } catch (e) {
      console.warn('LINE OAuth session parse failed', e)
    }

    sessionStorage.removeItem(EXTERNAL_OAUTH_SESSION_KEY)
    return null
  }

  function saveExternalOAuthSession(data) {
    if (!data?.userId || !data?.displayName || !data?.accessToken) return

    const expiresInSeconds = Number(data.expiresIn)
    const expiresInMs = Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? expiresInSeconds * 1000 : 30 * 60 * 1000

    sessionStorage.setItem(
      EXTERNAL_OAUTH_SESSION_KEY,
      JSON.stringify({
        userId: data.userId,
        displayName: data.displayName,
        pictureUrl: data.pictureUrl ?? null,
        accessToken: data.accessToken,
        expiresAt: Date.now() + expiresInMs,
      })
    )
  }

  function applyExternalOAuthSession(session) {
    userId.value = session.userId
    displayName.value = session.displayName
    pictureUrl.value = session.pictureUrl ?? null
    lineAccessToken.value = session.accessToken
    startMemberProfileSync(session.userId, session.displayName)
    initialized.value = true
  }

  // 登入時透過 Edge Function 同步 members；production 不信任前端傳入的 LINE 身分。
  function isHomeEntry() {
    const liffState = new URLSearchParams(window.location.search).get('liff.state')
    const route = (liffState ?? window.location.hash).replace(/^#/, '')
    return !route.startsWith('/') || route === '/' || route.startsWith('/?')
  }

  async function syncMember(uid, name) {
    try {
      const profile = await syncMemberProfile({
        userId: uid,
        displayName: name,
        lineAccessToken: lineAccessToken.value,
        includeParticipationCount: isHomeEntry(),
      })
      if (!profile) {
        memberProfileError.value = true
        memberProfileAuthFailed.value = true
        return
      }
      role.value = profile.role
      gender.value = profile.gender
      approvedAt.value = profile.approvedAt
      isSeason.value = profile.isSeason
      participationCount.value = profile.participationCount
      pendingApprovalCount.value = profile.pendingApprovalCount
      localStorage.removeItem(AUTO_RELOGIN_AT_KEY)
    } catch (e) {
      console.warn('syncMember exception', e)
      memberProfileError.value = true
      memberProfileAuthFailed.value = e?.isAuthFailure === true
      if (memberProfileAuthFailed.value && canAutoRelogin()) {
        try {
          localStorage.setItem(AUTO_RELOGIN_AT_KEY, String(Date.now()))
          reloginOutsideLiffClient()
          // 即將跳轉到 LINE 登入，維持載入中狀態，不要閃出錯誤畫面。
          await new Promise(() => {})
        } catch (reloginError) {
          console.warn('LINE auto re-login failed', reloginError)
        }
      }
    }
  }

  function startMemberProfileSync(uid, name) {
    memberProfileInitialized.value = false
    memberProfileError.value = false
    memberProfileAuthFailed.value = false
    participationCount.value = null
    memberProfilePromise = syncMember(uid, name).finally(() => {
      memberProfileInitialized.value = true
    })
    return memberProfilePromise
  }

  async function ensureMemberProfile() {
    await initialize()
    await memberProfilePromise
  }

  async function refreshMemberProfile() {
    if (!userId.value) return
    await startMemberProfileSync(userId.value, displayName.value)
  }

  // LIFF 把憑證存在 localStorage；關閉 LIFF 視窗後 LINE 會撤銷憑證，但瀏覽器裡的舊憑證還在，
  // 之後從 LINE 內建瀏覽器或外部瀏覽器開啟時會拿到已失效的憑證。登出清掉它再重新登入。
  function reloginOutsideLiffClient() {
    sessionStorage.removeItem(EXTERNAL_OAUTH_SESSION_KEY)
    if (liff.isLoggedIn()) liff.logout()
    login()
  }

  // 自動重新登入在冷卻時間內只做一次，避免憑證持續被拒絕時無限跳轉。
  function canAutoRelogin() {
    try {
      if (isLocalDevelopment() || liff.isInClient()) return false
      const lastAttemptAt = Number(localStorage.getItem(AUTO_RELOGIN_AT_KEY))
      return !Number.isFinite(lastAttemptAt) || Date.now() - lastAttemptAt > AUTO_RELOGIN_COOLDOWN_MS
    } catch (e) {
      return false
    }
  }

  // 「重新確認」用：LINE 憑證失效時，拿同一個憑證重試不會成功，改為重新登入取得新的憑證。
  async function retryMemberProfile() {
    if (!memberProfileAuthFailed.value || isLocalDevelopment()) return refreshMemberProfile()

    try {
      // LIFF Browser 內不能呼叫 liff.login()，重新載入讓 LINE 重新發放憑證。
      if (!liff.isInClient()) {
        reloginOutsideLiffClient()
        return
      }
    } catch (e) {
      console.warn('LINE re-login failed', e)
    }
    window.location.reload()
  }

  async function getLiffProfile() {
    // liff.init() 取得的 ID token 已含有主 profile，避免額外呼叫 Profile API。
    // 這些資料只用於前端顯示；後端仍以 access token 向 LINE 驗證身分。
    try {
      const idToken = liff.getDecodedIDToken()
      if (idToken?.sub && idToken.name) {
        return {
          userId: idToken.sub,
          displayName: idToken.name,
          pictureUrl: idToken.picture ?? null,
        }
      }
    } catch (error) {
      console.warn('LIFF ID token profile unavailable', error)
    }

    // 尚未開啟 openid scope 或 SDK 沒有 ID token 時，維持既有登入行為。
    return liff.getProfile()
  }

  function applyLiffProfile(profile) {
    userId.value = profile.userId
    displayName.value = profile.displayName
    pictureUrl.value = profile.pictureUrl
    lineAccessToken.value = liff.getAccessToken()
    startMemberProfileSync(profile.userId, profile.displayName)
  }

  async function initializeClient() {
    if (isLocalDevelopment()) {
      if (isLocalDevProject(SUPABASE_URL)) {
        lineAccessToken.value = LOCAL_DEV_LOGIN
        await startMemberProfileSync(LOCAL_DEV_USER_ID, 'Dev User')
        if (memberProfileError.value) {
          lineAccessToken.value = null
          console.warn('本機登入失敗，請檢查 dev Supabase 的 dev-user-001 帳號與 Edge Function 部署。')
        } else {
          userId.value = LOCAL_DEV_USER_ID
          displayName.value = 'Dev User'
        }
      }
      initialized.value = true
      return
    }

    // 保留舊版自訂 OAuth 的 callback 相容性；但 LIFF SDK 自己的登入 callback
    // 也會帶 code/state，且包含 liffClientId/liffRedirectUri，必須交回 liff.init() 處理。
    const callbackParams = new URLSearchParams(window.location.search)
    const isLiffLoginCallback = callbackParams.has('liffClientId') || callbackParams.has('liffRedirectUri')
    const hasOAuthCallback = !isLiffLoginCallback && hasLineOAuthCallback()
    const oauthCode = hasOAuthCallback ? consumeOAuthCallback() : null

    function clearLiffLoginCallback() {
      if (!isLiffLoginCallback) return

      const url = new URL(window.location.href)
      for (const key of ['code', 'state', 'liffClientId', 'liffRedirectUri']) {
        url.searchParams.delete(key)
      }
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    }
    if (oauthCode) {
      try {
        const { data, error } = await supabase.functions.invoke('line-token', {
          body: { code: oauthCode.code, codeVerifier: oauthCode.codeVerifier, redirectUri: LINE_OAUTH_REDIRECT_URI },
        })
        if (!error && data?.userId && data?.displayName && data?.accessToken) {
          saveExternalOAuthSession(data)
          applyExternalOAuthSession({
            userId: data.userId,
            displayName: data.displayName,
            pictureUrl: data.pictureUrl ?? null,
            accessToken: data.accessToken,
          })
          // 還原登入前的頁面，交由 App.vue 透過 router.replace 處理
          const targetHash = oauthCode.redirectHash
          if (targetHash && targetHash !== '#/') {
            pendingRedirect.value = targetHash.startsWith('#') ? targetHash.slice(1) : targetHash
          }
          return
        }
      } catch (e) {
        console.warn('LINE OAuth token exchange failed', e)
      }
      // token exchange 失敗，降級為訪客狀態
      initialized.value = true
      return
    }
    if (hasOAuthCallback) {
      initialized.value = true
      return
    }

    try {
      await liff.init({
        liffId: LIFF_ID,
        // LINE 內建瀏覽器與一般外部瀏覽器都會被 LIFF 視為 external。
        // 交由 SDK 啟動登入，才能沿用 LINE App 的既有登入狀態。
        withLoginOnExternalBrowser: true,
      })
      clearLiffLoginCallback()

      if (!liff.isInClient()) {
        const savedOAuthSession = readExternalOAuthSession()
        if (savedOAuthSession) {
          applyExternalOAuthSession(savedOAuthSession)
          return
        }
      }

      // LIFF 自行啟動登入。LIFF Browser 中不能再次呼叫 liff.login()。
      if (liff.isLoggedIn()) applyLiffProfile(await getLiffProfile())
      initialized.value = true
    } catch (e) {
      console.error('LIFF init failed', e)

      // liff.init() 在處理 liff.state 並呼叫 location.replace() 後會拋出錯誤（設計如此）。
      // 若頁面 URL 仍帶有 liff.state，代表 LIFF 已觸發 redirect 但尚未完成；
      // 此時等一小段時間讓 redirect 自然發生，若還沒跳走就手動補上 redirect，
      // 避免 userId = null → 觸發多餘的 liff.login() → LINE WebView 白畫面。
      const liffState = new URLSearchParams(window.location.search).get('liff.state')
      if (liffState) {
        await new Promise(resolve => setTimeout(resolve, 300))
        if (new URLSearchParams(window.location.search).has('liff.state')) {
          const targetHash = liffState.startsWith('#') ? liffState : '#' + liffState
          window.location.replace(window.location.origin + window.location.pathname + targetHash)
          return
        }
      }

      clearLiffLoginCallback()

      // 從通知連結進入時，liff.init() 會透過 hash change 完成 liff.state redirect（SPA 跳轉，不重載頁面），
      // 此時 LIFF auth 已完成但 liff.init() 已拋出，需在此補上 profile 取得。
      try {
        if (liff.isInClient() && liff.isLoggedIn()) {
          const profile = await getLiffProfile()
          applyLiffProfile(profile)
        }
      } catch (profileErr) {
        console.warn('LIFF profile fetch after liff.state redirect failed', profileErr)
      }

      initialized.value = true
    }
  }

  function initialize() {
    if (!initializationPromise) {
      initializationPromise = initializeClient()
    }
    return initializationPromise
  }

  async function getLineAccessToken() {
    await initialize()
    if (lineAccessToken.value) return lineAccessToken.value
    if (!isLocalDevelopment() && liff.isLoggedIn()) {
      lineAccessToken.value = liff.getAccessToken()
      return lineAccessToken.value
    }
    return null
  }

  async function updateGender(newGender) {
    if (!userId.value) return
    const value = newGender || null
    const lineToken = await getLineAccessToken()
    const ok = await updateMemberGender({ userId: userId.value, displayName: displayName.value, gender: value, lineAccessToken: lineToken })
    if (ok) gender.value = value
    else console.warn('updateGender error')
  }

  // 從 LINE 跳到手機的預設瀏覽器。LIFF Browser 用 SDK 開啟；
  // LINE 一般內建瀏覽器則靠網址上的 openExternalBrowser=1 讓 LINE 接手。
  function openExternalBrowser(url) {
    try {
      if (liff.isInClient()) {
        liff.openWindow({ url, external: true })
        return
      }
    } catch (e) {
      console.warn('LIFF openWindow failed', e)
    }
    window.location.href = url
  }

  function login() {
    // 清空 singleton，確保跳轉回來後重新初始化（避免 same-page 跳轉時舊 promise 已完成）
    initializationPromise = null
    memberProfilePromise = null
    memberProfileInitialized.value = false
    if (isLocalDevelopment()) return initialize()
    liff.login({ redirectUri: window.location.href })
  }

  return {
    initialized,
    userId,
    displayName,
    pictureUrl,
    lineAccessToken,
    role,
    gender,
    approvedAt,
    memberProfileError,
    isSeason,
    participationCount,
    pendingApprovalCount,
    memberProfileInitialized,
    pendingRedirect,
    initialize,
    ensureMemberProfile,
    refreshMemberProfile,
    retryMemberProfile,
    getLineAccessToken,
    login,
    openExternalBrowser,
    updateGender,
  }
})
