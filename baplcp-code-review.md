# BAPLCP Signup — Code Review 改善清單

- 審查版本：`3.2.12`
- 審查 Commit：`605d99ab06a9d4d752b28cc1e2a28ee8bb562e11`
- 文件用途：記錄前次 Code Review 發現的問題、建議修正方式及驗收條件。
- 狀態：待修正（未修改原始碼）。

> 本文件依前次靜態程式碼審查整理，未重新執行測試或驗證正式環境。檔案行號以審查版本為準；修正後可能變動。驗收條件為建議新增的工程要求，並非已通過的測試結果。

## 1. 優先級定義

| 優先級 | 定義 | 建議處理時機 |
| --- | --- | --- |
| P1 | 高風險：資安、隱私或核心業務資料一致性問題 | 優先修正 |
| P2 | 中風險：可靠性、防禦深度或工程品質問題 | 下一階段修正 |
| P3 | 改善項目：可維護性、型別安全及部署工具品質 | 持續改善 |

## 2. 改善項目總覽

| 完成 | ID | 優先級 | 項目 |
| --- | --- | --- | --- |
| ☐ | CR-01 | P1 | LINE 通知 API 缺少呼叫者驗證 |
| ☐ | CR-02 | P1 | 會員及報名資料公開範圍過大 |
| ☐ | CR-03 | P1（條件式） | Dev Admin Bypass 信任 Origin Header |
| ☐ | CR-04 | P1 | 季打請假與來賓更新缺乏原子性 |
| ☐ | CR-05 | P1 | 後端未完整阻擋已結束活動的報名異動 |
| ☐ | CR-06 | P2 | 繳費狀態 Toggle 存在競態條件 |
| ☐ | CR-07 | P2 | 管理操作未驗證目標資料與活動的關聯 |
| ☐ | CR-08 | P2 | LINE Access Token 未確認 Channel 歸屬 |
| ☐ | CR-09 | P2 | OAuth 流程缺少 PKCE |
| ☐ | CR-10 | P2 | 定時通知缺少冪等性設計 |
| ☐ | CR-11 | P2 | API 輸入大小限制不足 |
| ☐ | CR-12 | P2 | CI/CD 未執行測試即部署 |
| ☐ | CR-13 | P3 | 部署部分失敗仍回傳成功 Exit Code |
| ☐ | CR-14 | P3 | 前後端資料驗證與型別契約需整合 |
| ☐ | CR-15 | P3 | Edge Functions 共用程式碼重複 |

共 15 項：P1 5 項、P2 7 項、P3 3 項。

## 3. P1 — 高風險項目

### CR-01 — LINE 通知 API 缺少呼叫者驗證

**相關檔案**

- `supabase/functions/notify-activity-reminder/index.ts:74`
- `supabase/functions/notify-registration-open/index.ts:143`
- `scripts/deploy-cloud-functions.sh:160`
- `scripts/powershell/deploy-supabase.ps1:183`

**問題描述**

通知 Edge Functions 直接進入處理流程，未驗證呼叫者身分；部署腳本又對所有 Functions 使用 `--no-verify-jwt`。通知功能持有 Service Role Key 與 LINE Channel Access Token，但未建立相應的呼叫者信任邊界。

**可能影響**

未授權呼叫可能在符合通知條件時造成重複發送、消耗 LINE API 額度、增加資料庫及 Function 負載。

**修正建議**

- 為排程通知建立專用伺服器端驗證機制，例如 `CRON_SECRET`；禁止將 Secret 放入前端、公開 Repository 或日誌。
- 驗證 HTTP Method，缺少或錯誤憑證時拒絕請求；未設定 Secret 時採 fail-closed。
- 同步更新實際排程與部署設定，並搭配 CR-10 的通知去重及適當速率限制。

**驗收條件**

- [ ] 未提供或提供錯誤憑證的請求回傳 401/403，不執行通知或具副作用的資料庫操作。
- [ ] 合法排程可正常觸發通知。
- [ ] 缺少必要環境變數時不得放行。
- [ ] 部署後確認兩個通知端點均受保護，並新增回歸測試。

### CR-02 — 會員及報名資料公開範圍過大

**相關檔案**

- `supabase/migrations/20260605001000_restore_public_member_registration_reads.sql:7-23`
- `src/services/registrationService.js:97-140`

**問題描述**

前次審查發現 `members`、`registrations` 對 `anon`、`authenticated` 授予 SELECT 權限，公開讀取政策使用 `using (true)`。「我的紀錄」也由前端指定 `userId` 查詢。前端查詢條件不等同於伺服器端授權，可能使 LINE User ID、會員審核資訊、繳費狀態及歷史報名等超出公開功能所需的資料可被讀取。

**可能影響**

會員隱私、個人資料及歷史活動紀錄可能超出預期公開範圍。

**修正建議**

- 明確定義公開訪客、會員本人及主揪各自可讀取的欄位與資料範圍。
- 對公開名單提供採欄位白名單的 RPC 或 View，並驗證其底層授權；不可只依靠前端隱藏欄位。
- 個人紀錄及管理資料改由受保護的 Edge Function 或適當的 RLS 政策提供，由後端確認身分與權限。
- 同步遷移前端 Service 及 Realtime 訂閱，再撤銷不必要的整表讀取權限，避免既有功能失效。

**驗收條件**

- [ ] 匿名使用者只能取得明確核准的公開資料。
- [ ] 一般會員無法取得其他會員的非公開資料。
- [ ] 主揪僅能依授權範圍讀取管理資料。
- [ ] 公開名單、我的紀錄、管理頁面與 Realtime 功能正常。
- [ ] 在測試資料庫中以各角色驗證實際 Grant、RLS、RPC 與 View 權限。

### CR-03 — Dev Admin Bypass 信任 Origin Header

**相關檔案**

- `supabase/functions/_shared/function-utils.ts:47-49`

**問題描述**

`isLocalDevAdminRequest()` 在 `ALLOW_DEV_ADMIN=true` 且 Origin 符合 localhost/127.0.0.1 條件時提供開發用管理員判斷。Origin Header 不是可靠的呼叫者身分證明。

**可能影響**

若正式環境錯誤啟用此設定，可能導致活動管理、報名管理、會員審核及繳費管理等權限遭繞過。此為條件式風險；前次審查未確認正式環境的實際設定。

**修正建議**

- 將開發用管理員身分機制隔離於本機測試環境，優先從正式部署程式中移除 bypass。
- 不以 Origin 作為驗證依據；如須保留測試機制，使用獨立且可靠的伺服器端驗證及環境限制。
- 檢查正式環境變數與部署設定。

**驗收條件**

- [ ] 正式部署不具備可透過 Origin 啟用的管理員 bypass。
- [ ] 未登入及一般會員均無法執行管理操作。
- [ ] 本機開發仍可使用隔離的測試身分機制。
- [ ] 新增正式環境禁止 bypass 的回歸測試或部署檢查。

### CR-04 — 季打請假與來賓更新缺乏原子性

**相關檔案**

- `supabase/functions/registration-action/registrationCommands.ts:87-97`

**問題描述**

`setSeasonRegistrationDateStatus()` 與 `writeRegistrationGuests()` 分別執行；請假更新可能先成功提交，但來賓更新失敗。`finally` 區塊仍可能執行請假通知，造成 API 回傳失敗、資料部分更新且通知已發送的不一致狀態。

**可能影響**

活動名單、候補遞補、請假紀錄及退款計算可能受到影響。

**修正建議**

- 參考現有 `save_registration_action_v1`，建立單一資料庫 RPC（例如 `save_season_leave_action_v1`）。
- 在同一 Transaction 驗證季打資格、更新場次請假狀態及來賓資料；任一步驟失敗時完整回滾。
- 成功提交後才觸發通知；必要時使用 CR-10 的通知工作紀錄處理重試。

**驗收條件**

- [ ] 任一資料庫操作失敗時，請假與來賓資料均保持原狀。
- [ ] 成功時兩項資料同步更新。
- [ ] 交易失敗時不發送成功通知。
- [ ] 新增失敗回滾、重送與併發操作的整合測試。

### CR-05 — 後端未完整阻擋已結束活動的報名異動

**相關檔案**

- `src/composables/useSignupInteraction.js:88`
- `supabase/functions/registration-action/registrationCommands.ts:60-98`
- `supabase/migrations/20261004164941_allow_second_guest_after_priority_cutoff.sql:127-155`

**問題描述**

前端會在活動結束後隱藏報名按鈕，但後端報名 RPC 主要檢查開放及自訂截止時間，季打請假流程也缺少統一的活動結束時間檢查。UI 限制不能取代後端業務規則。

**可能影響**

已結束場次的臨打報名、取消及季打請假紀錄可能被修改，影響歷史出席及退款計算。

**修正建議**

- 明確定義未開放、報名中、已截止及已結束等狀態的允許操作。
- 使用伺服器或資料庫時間，在 RPC 中統一檢查場次實際結束時間。
- 一般會員不得異動已結束場次；如主揪需要更正歷史資料，應使用明確授權的管理流程，建議保留異動紀錄。
- 統一使用專案現有的台灣時區工具及資料庫時間規則。

**驗收條件**

- [ ] 已結束場次拒絕一般會員新增、取消及變更請假等報名異動。
- [ ] 直接呼叫 API 也受到相同規則限制。
- [ ] 活動截止與結束時間的邊界測試通過。
- [ ] 已核准的主揪更正流程可正常運作，不影響既有合法操作。

## 4. P2 — 中風險項目

### CR-06 — 繳費狀態 Toggle 存在競態條件

**相關檔案**：`supabase/functions/registration-action/actionHandlers.ts:94-114`

**問題描述**

目前先讀取繳費狀態再反轉 Boolean。多位主揪同時操作可能發生 lost update；請求成功但回應逾時後重送，也可能將狀態再次反轉。

**修正建議**

- 將 `admin-toggle-payment` 改為指定最終狀態的操作（例如 `admin-set-payment`，傳入 `paid: true/false`）。
- 嚴格驗證可更新的欄位，並在必要時加入版本或條件更新機制，處理不同管理員的衝突操作。
- 同步修改前端 Service 與畫面互動。

**驗收條件**

- [ ] 重送相同繳費請求不會反轉狀態。
- [ ] 同時更新的結果符合明確定義的衝突處理規則。
- [ ] 非允許的欄位或狀態不得更新。
- [ ] 新增重送與併發測試。

### CR-07 — 管理操作未驗證目標資料與活動的關聯

**相關檔案**：`supabase/functions/registration-action/actionHandlers.ts:94-136`

**問題描述**

`admin-toggle-payment` 與 `admin-remove-member` 雖有主揪角色驗證，但未完整確認 `registrationId` 或 `guestId` 是否屬於請求的 `activityId` 及目標場次。現有主揪屬全站管理權限，因此不直接認定為跨權限 IDOR，但屬 API 契約及資料完整性缺陷。

**修正建議**

- 查詢或更新時同時限制活動 ID、場次 ID 及目標資料 ID。
- 驗證取消狀態、參與者類型及操作是否相容。
- 以資料庫條件更新或 RPC 確保關聯驗證與異動一致。

**驗收條件**

- [ ] 不同活動或場次的目標 ID 不得造成資料異動。
- [ ] 不存在或不符合操作條件的資料回傳明確錯誤。
- [ ] 合法的主揪管理操作不受影響。

### CR-08 — LINE Access Token 未確認 Channel 歸屬

**相關檔案**：`supabase/functions/_shared/function-utils.ts:33-45`

**問題描述**

後端透過 LINE Profile API 取得使用者身分，但未確認 Access Token 是否由本專案指定的 LINE Login Channel 核發，也未明確檢查有效期限及必要 Scope。實際跨 Channel 影響取決於 LINE Provider 配置，尚未驗證。

**修正建議**

- 依 LINE 官方 Token Verification 機制驗證 Token，並比對預期 Channel ID、有效期限及必要 Scope。
- 將驗證集中於共用 Authentication 模組，避免各 Function 行為不一致。
- 驗證失敗時拒絕操作，避免在日誌記錄完整 Token。

**驗收條件**

- [ ] 正確 Channel 核發且有效的 Token 可正常使用。
- [ ] 其他 Channel、過期或無效 Token 被拒絕。
- [ ] 所有受保護端點使用一致的驗證流程。

### CR-09 — OAuth 流程缺少 PKCE

**相關檔案**

- `src/utils/lineOAuth.js:77-89`
- `supabase/functions/line-token/index.ts:46-55`

**問題描述**

現有 OAuth 流程有使用密碼學安全亂數產生 State，但未導入 PKCE；sessionStorage 與 localStorage fallback 的 State TTL 驗證行為也不一致。

**修正建議**

- 依 LINE Login 支援的規格導入 PKCE S256，建立 `code_verifier`、`code_challenge` 並在 Token Exchange 時驗證。
- 保留 State 驗證，統一儲存路徑的 TTL 與一次性使用規則。
- 登入完成或失敗後清理暫存驗證資料，不記錄敏感憑證。

**驗收條件**

- [ ] 正常 LINE OAuth 與既有 LIFF 登入流程正常運作。
- [ ] 缺少或錯誤 verifier、錯誤 State、過期 State 均被拒絕。
- [ ] 兩種儲存路徑採一致的有效期限及清理規則。
- [ ] 新增 OAuth 正常及異常流程測試。

### CR-10 — 定時通知缺少冪等性設計

**相關檔案**

- `supabase/functions/notify-registration-open/index.ts:157-185`
- `supabase/functions/notify-activity-reminder/index.ts:282-284`

**問題描述**

通知以時間窗口篩選活動，但前次審查未見持久化的發送紀錄與唯一鍵。排程重複、併發執行或部分成功後重試可能造成通知重複或漏發。

**修正建議**

- 新增 `notification_jobs` 或 `notification_deliveries`，紀錄通知類型、活動/場次、預定時間、狀態、實際發送時間、重試次數與錯誤。
- 使用符合通知業務語意的唯一鍵及原子化工作領取機制，避免重複處理。
- 依 LINE API 實際支援的機制使用穩定的重試識別碼，並處理「已發送但尚未紀錄成功」的不確定狀態。
- 設定有限重試、失敗追蹤及必要的告警。

**驗收條件**

- [ ] 同一通知工作重複或併發觸發時，不會因正常重試而重複建立工作。
- [ ] 部分失敗後可追蹤並重試未完成的通知。
- [ ] 對外部 API 逾時的不確定結果有明確處理方式，不盲目重送。
- [ ] 通知狀態、失敗原因及重試次數可查詢。

### CR-11 — API 輸入大小限制不足

**相關檔案**：`supabase/functions/registration-action/actionHandlers.ts:49`

**問題描述**

`parseSaveRegistrationInput(body, Number.MAX_SAFE_INTEGER)` 使輸入陣列上限過於寬鬆。即使資料庫後續有來賓人數限制，API 層仍可能耗費不必要的解析與驗證資源。

**修正建議**

- 分開定義 API 安全上限及會員/主揪業務上限。
- 限制 Request Body 大小、陣列長度與字串長度；超限時及早拒絕。
- 根據實際活動規模設定合理數值，並評估速率限制與執行時間限制。

**驗收條件**

- [ ] 超過安全上限的請求被拒絕，且不觸發資料庫異動。
- [ ] 符合業務規則的正常及主揪操作仍可使用。
- [ ] 新增上限值、超限及無效格式測試。

### CR-12 — CI/CD 未執行測試即部署

**相關檔案**

- `.github/workflows/deploy.yml:45-68`
- `package.json`

**問題描述**

現有 GitHub Actions 部署流程包括安裝、Build、Upload、Deploy，但未將既有前端 Node.js 測試及後端 Deno 測試列為部署前的品質關卡。

**修正建議**

- 將既有測試指令納入 CI，設定適用的 Node.js 與 Deno 執行環境。
- 依專案既有工具加入適當的 Lint、Type Check 及 Build 檢查。
- 建立測試資料庫，執行 Migration、RLS、RPC、交易回滾與併發整合測試。
- 部署工作必須依賴所有必要檢查成功；不得使用正式資料庫執行破壞性測試。

**驗收條件**

- [ ] 前端及後端測試均納入 CI。
- [ ] 任一必要檢查失敗時，部署不得執行。
- [ ] 測試環境與正式環境的憑證及資料隔離。
- [ ] 可從 CI 日誌確認測試結果與失敗原因。

## 5. P3 — 工程品質改善項目

### CR-13 — 部署部分失敗仍回傳成功 Exit Code

**相關檔案**

- `scripts/deploy-cloud-functions.sh:169-178`
- `scripts/powershell/deploy-supabase.ps1:194-204`

**問題描述**

部署腳本會紀錄失敗的 Functions，但最後仍以 Exit Code 0 結束，上層自動化流程可能將部分失敗誤判為成功。

**修正建議**

- 根據實際部署結果回傳 Exit Code：全部成功為 0，任一必要部署失敗為非 0。
- 輸出成功及失敗清單，明確處理 Migration 與 Function 版本相容性及部分部署後的復原方式。
- 同步修正 Bash 與 PowerShell 腳本。

**驗收條件**

- [ ] 全部部署成功時回傳 0。
- [ ] 任一必要部署失敗時回傳非 0，且列出失敗項目。
- [ ] Bash 與 PowerShell 的結果一致。

### CR-14 — 前後端資料驗證與型別契約需整合

**相關範圍**：`src/services/`、Edge Functions、RPC 回傳資料、活動及報名表單。

**問題描述**

前端使用 JavaScript，後端使用 TypeScript，但後端仍有 `supabase: any`、`body: Record<string, any>` 等型別，削弱編譯期檢查。前後端對欄位及資料格式的理解可能隨版本演進而不一致。

**修正建議**

- 優先對 Service、Action Payload、RPC 參數及回傳值建立明確型別契約。
- 使用 Supabase 產生的 Database Types，以及 Zod Schema 和 `z.infer`，減少重複維護。
- 在不破壞現有功能的前提下逐步縮減 `any`；不要求一次性將整個 Vue 專案轉為 TypeScript。

**驗收條件**

- [ ] 核心報名及管理 API 的請求與回應有明確型別及驗證規則。
- [ ] 核心資料庫操作使用對應 Database Types。
- [ ] 型別檢查能識別關鍵欄位不一致。
- [ ] 既有功能及測試未因型別重構而退化。

### CR-15 — Edge Functions 共用程式碼重複

**相關檔案**

- `supabase/functions/member-profile/index.ts`
- `supabase/functions/line-token/index.ts`
- `supabase/functions/_shared/function-utils.ts`

**問題描述**

多個 Functions 各自實作 `corsHeaders()`、`jsonResponse()`、`getLineProfile()` 等邏輯，可能造成身分驗證、安全修補及錯誤回應行為不一致。

**修正建議**

- 沿用現有 `_shared` 目錄，集中 Authentication、Authorization、CORS、HTTP 回應及錯誤處理。
- 搭配 CR-03、CR-08 的安全修正，統一各端點使用的驗證機制。
- 保留不同端點必要的權限、CORS 與回應差異，不將所有 Function 強制套用同一授權政策。

**驗收條件**

- [ ] 共用驗證與 HTTP 工具不再有不必要的重複實作。
- [ ] 各端點的角色及權限規則保持正確。
- [ ] 共用模組有測試，且既有 API 回應契約未意外改變。

## 6. 建議實作順序

### 第一階段：資安修補

- [ ] CR-01：通知 API 呼叫者驗證。
- [ ] CR-03：隔離 Dev Admin Bypass，確認正式環境設定。
- [ ] CR-02：縮小匿名資料讀取範圍，遷移前端相關功能。
- [ ] CR-08：LINE Token Channel 驗證。
- [ ] CR-09：PKCE 與 OAuth State TTL。

### 第二階段：業務可靠性

- [ ] CR-04：季打請假及來賓更新原子化。
- [ ] CR-05：後端統一阻擋已結束場次異動。
- [ ] CR-06：繳費 Toggle 改為指定最終狀態。
- [ ] CR-07：管理操作驗證活動及場次關聯。
- [ ] CR-10：通知冪等、重試與發送狀態追蹤。

### 第三階段：工程品質

- [ ] CR-11：API 輸入安全上限。
- [ ] CR-12：CI/CD 自動化測試關卡（建議可提前並行實作）。
- [ ] CR-13：部署 Exit Code 與失敗處理。
- [ ] CR-14：逐步整合型別及資料契約。
- [ ] CR-15：整合共用工具（Authentication 部分可與第一階段一起實作）。

## 7. 完成定義（Definition of Done）

每項修正建議符合以下條件後再標記完成：

- [ ] 原始碼及必要的 SQL Migration 已修正。
- [ ] 該項目的驗收條件全部通過。
- [ ] 新增或更新對應回歸測試，既有測試及 Build 通過。
- [ ] 前後端契約、權限及資料庫 Schema 相容性已確認。
- [ ] 如涉及部署、環境變數或排程，相關設定及文件已同步更新。
- [ ] 如涉及敏感資料或核心交易，已在隔離測試環境驗證實際權限與資料一致性。

## 8. 審查限制與待確認事項

- 前次審查為原始碼及 SQL Migration 靜態分析，未執行正式站滲透測試。
- 前端測試因相依套件缺少而未能完成；後端 Deno 測試因環境未安裝 Deno 而未執行。
- Production Build、第三方套件 CVE 掃描及正式資料庫 RLS 實測尚未執行。
- 正式環境的 `ALLOW_DEV_ADMIN`、JWT Gateway 設定、排程驗證及實際資料庫權限仍須確認。
- 會員資料公開欄位、主揪歷史更正權限、API 安全上限與通知重試策略須依實際產品需求決定。
- 本清單不要求全面重構或更換 Vue、Supabase 等現有技術堆疊。
