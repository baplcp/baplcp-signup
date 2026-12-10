export const LOCAL_DEV_USER_ID = 'dev-user-001'
export const LOCAL_DEV_LOGIN = `local-dev:${LOCAL_DEV_USER_ID}`

// This is the disposable project configured in .env.development.
export function isLocalDevProject(supabaseUrl: string) {
  return supabaseUrl.replace(/\/$/, '') === 'https://jloqqjshyyfmwdmtbctg.supabase.co'
}
