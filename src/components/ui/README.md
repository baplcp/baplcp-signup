# 共用 UI 元件

這一層提供呈現、原生控制項互動與通用狀態。業務元件組合 UI 並處理領域資料，路由頁面與 composable 負責載入、導覽、驗證與送出流程。

## 目錄與使用方式

- 元件以 `Ui` 開頭，檔名使用 PascalCase，例如 `UiDialog.vue`。使用端透過 `~/components/ui/UiDialog.vue` 直接匯入。
- 使用 Vue 3 的 JavaScript `<script setup>`。可編輯的值使用 `modelValue` 與 `update:modelValue`。對話框使用由父層控制的 `open`，父層收到關閉或確認事件後決定下一步。
- 使用 props 傳入唯讀資料，使用事件回報互動。當呼叫端需要提供任意標記時，透過 slot 組合。
- 元件樣式優先使用 scoped CSS 及 `src/assets/styles/tokens.css` 的 token。共用對話框的版型與動畫沿用全站樣式，`modalDialog.js` 是此目錄內的焦點與捲動管理實作。
- 保留原生按鈕與輸入框的焦點語意，使用 `disabled`、`aria-pressed`、`aria-invalid` 等屬性表達狀態。

## 元件 API

### UiDialog

支援置中對話框、選單與底部面板的基礎元件。內容傳送到 `body`。開啟時管理焦點、背景互動和頁面捲動，關閉後嘗試還原焦點。

- Props
  - `open: Boolean`、`title: String` 必填。`title` 是對話框的無障礙名稱。
  - `overlayClass`、`contentClass: String | Array | Object` 必填，分別設定遮罩與面板。
  - `zIndex: Number | String` 預設 `null`，由 CSS 決定堆疊層級。
  - `closeOnOutside`、`closeOnEscape: Boolean` 預設 `true`。
  - `unmountOnHide: Boolean` 預設 `false`。設為 `true` 時在離場動畫完成後卸載內容。
- Emits　`close()` 代表允許的外部點擊或 Escape 請求關閉。
- Slots　預設 slot 放置面板內容與操作。額外 attributes 與原生事件監聽傳給面板，元件管理面板的 ID、角色、標題連結與焦點。

```vue
<UiDialog :open="isOpen" title="說明" overlay-class="shared-dialog-overlay" content-class="shared-dialog" @close="isOpen = false">
  <p>請先確認資料。</p>
  <button type="button" @click="isOpen = false">關閉</button>
</UiDialog>
```

### UiConfirmDialog

顯示標題、說明、取消與確認按鈕。用於移除成員、請假與移除日期。

- Props　`open: Boolean`、`title: String`、`copy: String`、`confirmText: String` 必填。`cancelText: String` 預設「取消」。`tone` 可用 `danger` 或 `warning`，預設 `danger`。`zIndex: Number | String` 預設 `null`。`confirmButtonRef` 選填，可傳入 Vue ref 供呼叫端聚焦確認按鈕。
- Emits　`confirm()` 由確認按鈕觸發。`cancel()` 由取消按鈕或面板關閉請求觸發。
- Slots　固定雙按鈕版型。需要自訂內容與操作時使用 `UiDialog`。

```vue
<UiConfirmDialog :open="confirming" title="移除項目？" copy="移除後無法復原。" confirm-text="確認移除" @cancel="confirming = false" @confirm="removeItem" />
```

### UiAlertDialog

顯示標題、說明與一個確認按鈕。用於報名及活動表單的操作結果。呼叫端可分別處理確認按鈕與關閉請求。

- Props　`title: String`、`copy: String` 必填。`open: Boolean` 預設 `false`。`confirmText: String` 預設「確認」。`overlayClass: String | Array | Object` 可附加遮罩版型。`confirmButtonRef` 選填，可傳入 Vue ref。`z-index`、`close-on-outside`、`close-on-escape` 與 `unmount-on-hide` 由 `UiDialog` 接收。
- Emits　`confirm()` 由確認按鈕觸發。`close()` 由允許的面板關閉請求觸發。
- Slots　固定單按鈕版型。需要自訂內容與操作時使用 `UiDialog`。

```vue
<UiAlertDialog :open="saved" title="已儲存" copy="設定已更新。" @close="saved = false" @confirm="saved = false" />
```

### UiFeedback

呈現載入中、空資料或錯誤提示。載入與錯誤分別使用 `status` 與 `alert` 語意。

- Props　`kind: 'loading' | 'empty' | 'error'`、`message: String` 必填。
- Emits　`retry()` 由錯誤提示的「重新載入」按鈕觸發。
- Slots　固定訊息與重試版型。

```vue
<UiFeedback v-if="loading" kind="loading" message="載入中…" />
<UiFeedback v-else-if="loadError" kind="error" message="無法載入資料。" @retry="loadData" />
<UiFeedback v-else-if="items.length === 0" kind="empty" message="目前沒有資料。" />
```

### UiSegmentedControl

用一組原生按鈕呈現單一選項。按鈕保留 Tab、Enter 與 Space 操作，並以 `aria-pressed` 回報目前選擇。

- Props　`items: Array<{ label: string, value: string | number, disabled?: boolean }>` 及 `modelValue: String | Number` 必填。每個選項的 `value` 應唯一。`variant` 可用 `underline`（預設）或 `filled`。請提供 `aria-label` 或 `aria-labelledby`。
- Emits　`update:modelValue(value)` 將按下的選項值回報給父層。
- Slots　選項文字由 `items` 提供。

```vue
<UiSegmentedControl
  v-model="period"
  :items="[
    { label: '近期', value: 'recent' },
    { label: '全部', value: 'all' },
  ]"
  aria-label="查詢期間"
/>
```

### UiChoiceCard

具有選取樣式的按鈕卡片，可附加欄位或說明。

- Props　`title: String` 必填。`copy: String` 預設空字串。`active`、`condensed`、`disabled: Boolean` 預設 `false`。`condensed` 會縮小卡片並隱藏額外內容。`disabled` 套用至選取按鈕，slot 內的表單控制由呼叫端管理。
- Emits　`select()` 由選取按鈕觸發。
- Slots　預設 slot 放置卡片的額外內容，位於選取按鈕下方。

```vue
<UiChoiceCard title="自訂" copy="設定自己的選項" :active="custom" :condensed="!custom" @select="custom = true">
  <label>備註 <input v-model="note" /></label>
</UiChoiceCard>
```

### UiMoneyField

帶有標籤與 `$` 前綴的數字欄位，以無框的 `UiInput` 放在自有外框內，保留原生數字輸入的 `min="0"` 限制。

- Props　`id`、`name`、`label: String` 必填。`modelValue: Number | String` 預設空字串。`invalid: Boolean` 預設 `false`，同時設定錯誤樣式和 `aria-invalid`。
- Emits　`update:modelValue(value)` 先回報原始字串，包含清空時的空字串，再送出 `input(event)`。在 `input` 事件處理表單錯誤清除，於父層決定轉型與驗證。
- Slots　欄位標籤由 `label` 提供。額外 attributes 與事件監聽傳給原生 `input`，例如 `disabled`、`required` 或 `aria-describedby`。

```vue
<UiMoneyField v-model="fee" id="fee" name="fee" label="收費" :invalid="Boolean(feeError)" @input="feeError = ''" />
```

### UiInput

使用原生文字或數字輸入框，沿用全站欄位尺寸、字級與焦點樣式。

- Props　`modelValue: String | Number` 預設空字串。`invalid: Boolean` 同步錯誤狀態與 `aria-invalid`，未提供時省略該屬性。`borderless`、`raw: Boolean` 預設 `false`。使用 `borderless` 時由外層呈現邊框與錯誤提示。需要保留數字欄位的原始字串時使用 `raw`。
- Emits　`update:modelValue(value)` 預設沿用 Vue 原生 `v-model` 的組字及數字轉型行為。`raw` 模式直接回報原始字串。
- Slots　輸入框使用原生 attributes 與事件監聽，例如 `type`、`name`、`maxlength`、`aria-describedby`、`@input`。標籤及提示文字由呼叫端提供。

```vue
<label>
  <span>標題</span>
  <UiInput v-model="title" name="title" :maxlength="40" :invalid="Boolean(titleError)" />
</label>
```

### UiTimeSelect

用底部面板選取 24 小時制時間。可滑動或點按小時和分鐘，也可聚焦數值後用方向鍵、Home 和 End 調整。

- `v-model` 接受 `HH:mm` 或空字串。空白欄位開啟時預選 `06:00`。
- `label` 必填，用於欄位的無障礙名稱與面板標題。`placeholder` 選填，預設顯示 `label`。提供 `name` 時會輸出同名的隱藏欄位。
- `hour-only` 只顯示小時，選取時以整點寫入。`invalid` 顯示欄位錯誤，`disabled` 停用欄位，`z-index` 可設定面板堆疊層級。額外 attributes 傳給開啟面板的按鈕，例如 `id` 與 `aria-describedby`。
- 選取時間時立即更新 `v-model`，再送出 `confirm(value)`。按 Escape 或點選遮罩可關閉面板，並保留已選時間。

```vue
<UiTimeSelect v-model="startTime" name="startTime" label="開始時間" :invalid="Boolean(startTimeError)" @confirm="startTimeError = ''" />
```

## 新增元件

1. 先檢查現有元件與實際使用端，找出可共用的呈現、互動與狀態。
2. 讓父層傳入顯示資料與 UI 狀態，並透過事件把使用者意圖回報給業務元件或頁面。領域欄位轉換、Store、路由與 API 留在呼叫端。
3. 優先保留原生 HTML 語意與現有 Design Tokens。定義必要的 props、事件、slot 和 attributes 落點，檢查停用、焦點與鍵盤行為。
4. 遷移實際使用端，確認樣式與事件順序，清理舊匯入與未使用的實作，同步更新此文件。
