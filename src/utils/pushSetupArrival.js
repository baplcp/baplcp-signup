import { capturePushSetupRequest } from './pushSupport'

// 必須在 router 建立前執行：hash router 會把當下的查詢參數當成 base 保留在網址上。
capturePushSetupRequest()
