# Changelog

All notable changes to `livebuy-react-native-ui` (distributed via this mirror repository) will be
documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Distribution.** This package is served as a public git dependency
> (`git+https://github.com/ariesweng/livebuy-react-native-ui.git#v<ver>`). The published `<ver>`
> is read from this package's own `package.json` `version` field at release time; the channel
> itself is version-agnostic.

## [Unreleased]

## [1.25.1] - 2026-12-19

> **view-model，patch，無 BREAKING。** peer `livebuy-react-native` `^2.21.0` → `^2.21.1`（`check-ui-package-versions.sh` 要求精確對齊）；
> 本版沒有 ui 程式碼變更，隨 core `2.21.1`（原生依賴 `4.40.1`）與 reference-ui `1.25.1` 一起升。
> **驗證範圍**：發版準備，未重跑 view-model 驗證；**未經模擬器與真機實測。**

## [1.25.0] - 2026-12-19

> **view-model，minor，無 BREAKING。** peer `livebuy-react-native` `^2.20.0` → `^2.21.0`（`check-ui-package-versions.sh` 要求精確對齊）；
> 本版沒有 ui 程式碼變更，隨 core `2.21.0`（原生依賴 `4.40.0`、泰文 `th-TH`）與 reference-ui `1.25.0` 一起升。
> **驗證範圍**：發版準備，未重跑 view-model 驗證；**未經模擬器與真機實測。**

## [1.24.0] - 2026-12-19

> **view-model，minor，無 BREAKING。** peer `livebuy-react-native` `^2.19.0` → `^2.20.0`（`check-ui-package-versions.sh` 要求精確對齊）；
> 本版沒有 ui 程式碼變更，隨 core `2.20.0`（原生依賴 `4.39.0`）與 reference-ui `1.24.0` 一起升。
> **驗證範圍**：發版準備，未重跑 view-model 驗證；**未經模擬器與真機實測。**

## [1.23.0] - 2026-12-17

> **view-model，minor，無型別 BREAKING，但有 ⚠️ 升級後行為差異。** peer `livebuy-react-native` 維持 `^2.19.0`（**core 本輪沒有新版**，`check-ui-package-versions.sh` 對齊不變）；
> 原生依賴不變（Android `4.36.0`、iOS podspec `~> 4.36`），本版變更只在 JS 層。請與 `livebuy-react-native-reference-ui` `1.23.0` 一起升。
> **驗證範圍**：來源 change 經獨立驗收（`tsc --noEmit`、`npx jest`）。**未經模擬器與真機實測**；未驗證真機上 template 掛載時序與 `playing` 通知的實際順序。

### ⚠️ 升級後行為差異

- **條款同意改為「進入主播放時」跳出**（`comment-moderation-entry-trigger-rn-template`）：商家啟用留言檢舉與封鎖、使用者尚未同意、`moderationTermsMode` 為 `sdkManaged`、
  且本次播放 session 未明確拒絕時，**播放狀態第一次進入 `playing`（每一次 `playing` 通知都判定）就會彈出條款同意**，取代 1.22.0 的「第一次看到聊天室留言」；不再依賴聊天列。
  片頭（`startScreenPlaying`）與直播預告倒數（`awaitingLive`）不跳。同意／拒絕語意不變：**拒絕後每次開新播放器會再問**，同一播放器內換片不重問；已同意不再問；
  保險攔截（第一次按檢舉／封鎖前）與 `hostManaged` 行為不變。與非同步同意紀錄載入並存：載入期間不提前提示，載入完成後補判定。
  host 若已取得使用者同意、不想被問，仍需每次 `configure` 帶 `moderationTermsMode: 'hostManaged'` 並自負合規責任。
- **匯出函式 `shouldPromptTerms` 第 4 個參數 `hasChat` 改名 `enteredMainPlayback`**：型別同為 `boolean`、TypeScript 編譯相容，但**語意改變**（從「是否有聊天列」變成「是否已進入主播放」）。
  只影響直接呼叫此匯出函式的 host；只用 drop-in 容器或 reference-ui 的 host 不受影響。

### Added

- `attachPlayerTemplate` 新增選用 option `initialPlayerState`：template 掛上時補送一次當前播放狀態（由 reference-ui 容器帶入，見 `livebuy-react-native-reference-ui 1.23.0`）。新匯出 `nextEnteredMainPlayback`。

## [1.22.0] - 2026-12-17

> **view-model，minor，含 ⚠️ BREAKING（只影響對特定型別做窮舉或直接讀取的 host，見下）。** peer `livebuy-react-native` `^2.18.0` → `^2.19.0`
> （`check-ui-package-versions.sh` 要求精確對齊）；條款模式需要 core `2.19.0`。BREAKING 只涉型別，不移除 API、不改簽章，故依先例判 minor、不升 major。
> **驗證範圍**：來源 change 經獨立驗收（`tsc --noEmit`、`npx jest`）。**未經模擬器與真機實測。**

### ⚠️ BREAKING

- **`LBModerationPendingAction` 新增 `'enterChat'`，`LBModerationState` 的 `termsConsent.target` 改為可選**（`comment-moderation-adjustments-rn-template`）：
  `target` 只有 `pending: 'enterChat'`（提前條款）時為 `undefined`。host 若自行對這兩個型別做窮舉（例如 `switch (pending)` 沒有 default）或直接讀 `state.target`
  當作必有，需要補 `'enterChat'` 分支並處理 `undefined`。只經 `DefaultModeration` 動作方法、或只用 reference-ui／drop-in 容器的 host 不受影響
  （reference-ui 只比對 `termsConsent` 型別，TypeScript 編譯相容）。

### ⚠️ 升級後行為差異

- **條款同意提前**：商家啟用留言檢舉與封鎖、使用者尚未同意、且 `moderationTermsMode` 為 `sdkManaged` 時，**第一次看到聊天室留言就會彈出條款同意**
  （之前是第一次按檢舉／封鎖才彈）。只有使用者明確按「暫不同意」才算本 session 拒絕、不再彈；沒有聊天留言時不彈；
  裝置同意紀錄（非同步）尚未讀完前不提前提示，讀完為未同意才補彈。**host 若已在註冊時取得使用者同意、不想再被 SDK 問一次，需在每次 `configure` 帶
  `moderationTermsMode: 'hostManaged'`，並自負合規責任。** `hostManaged` 時完全不進條款流程、視為已同意。

### Changed

- **檢舉成功後立刻從檢舉者畫面隱藏該則留言**（`comment-moderation-adjustments-rn-template`）：記錄已檢舉的留言 id，直播 push、回放重建、還原快照三處都過濾；
  只影響被檢舉的那一則（封鎖仍是清掉該作者全部留言）。換片重置流程時一併清掉。
- 新匯出純函式 `effectiveTermsAccepted`、`shouldPromptTerms`、`isTermsRefusal`、`defaultModerationTermsMode`；`attachPlayerTemplate` 多選用 option `moderationTermsModeProvider`。

## [1.21.0] - 2026-12-16

> **view-model，minor，無 BREAKING（只新增公開 API）。** peer `livebuy-react-native` `^2.17.0` → `^2.18.0`（`check-ui-package-versions.sh` 要求精確對齊）。
> 條款同意持久化與自己的留言排除需要 core `2.18.0`＋原生 `4.36.0`；搭配舊原生模組時降級為記憶體實作／視為非自己，不崩潰。
> **驗證範圍**：`tsc --noEmit`、`npx jest` 通過（來源 change 經獨立驗收）。**未經模擬器與真機實測。**

### Added

- **留言檢舉與封鎖 view-model**（`sdk-comment-moderation-rn-template`）：`template.moderation`（`DefaultModeration`）提供入口旗標、長按選單 → 檢舉／封鎖流程狀態機、
  條款同意攔截、封鎖名單與操作結果（`reported`／`blocked(name)`／`unblocked`／`rateLimited`／`failed`，只回型別、不含文案）。
  `ChatFeedItem` 新增選用 `commentId`／`author`；新增 `MergedActivityFeed.removeChat`；`removed` 與本 session 已封鎖的作者會從 feed 濾掉。
  新增選用注入點 `moderationService`／`moderationTermsStore`／`moderationConfigProvider`（`attachPlayerTemplate` 同名轉送）。
- **條款同意預設改為裝置層級保留**（`moderation-terms-persistence-rn-template`）：預設 store 由記憶體改為 `NativeModerationTermsStore`
  （讀寫 core 的 `getModerationTermsAccepted`／`setModerationTermsAccepted`）；舊原生模組缺方法或失敗時降級為記憶體。host 注入的 store 一律優先，
  `InMemoryModerationTermsStore` 保留匯出。新匯出 `NativeModerationTermsStore`、`ModerationTermsCore`。
- **自己的留言不可長按**（`comment-moderation-own-comment-rn-template`）：`canOpenActions` 疊加非同步探測結果快取（`OwnAuthorCache`，經 core `isOwnAuthorKey`），
  未命中或失敗保守視為非自己；`VIDEO_COMMENT` 後重查、`logged_out` 清空。新匯出型別 `OwnAuthorProbe`；`attachPlayerTemplate` 多兩個選用 options。
  已知限制：首次長按可能早於探測完成、app 冷啟動前送出的舊留言比對不到、快取有上限。

### Changed

- **歡迎訊息 `greeting` 改用主播回覆版型**（`chat-greeting-ai-reply-rn-template`）：直播與回放的 `greeting` 顯示直播主名＋引用、不加 AI 標；
  回放的 `ai_reply` 帶 AI 標與引用。新增共用純函式 `chatRole(kind, reply)`；`replayChatRow` 回傳型別改為 `ChatRole`（只多一個選用的 `isAI`，既有欄位不變）。

## [1.20.0] - 2026-12-02

> **純 metadata 版號 bump，零內容變動。** peer `livebuy-react-native` `^2.16.0` → `^2.17.0`（`check-ui-package-versions.sh` 要求精確對齊）。

## [1.19.0] - 2026-11-27

> **view-model，minor，無 BREAKING、公開 API 不變。** peer `livebuy-react-native` `^2.15.1` → `^2.16.0`（`check-ui-package-versions.sh` 要求精確對齊）。
> **驗證範圍**：`tsc --noEmit`、`npx jest` 通過（來源 change 經獨立驗收）。**未經模擬器與真機實測。**

### Fixed

- 登出，或換成不同（或無法辨識）的會員登入時，`DefaultTemplate` 清除上一位觀眾的未領中獎、領獎結果與得標狀態，下一位觀眾不再看到
  （`template-clear-viewer-state-on-identity-change`）。同一會員重新登入（兩次 `external_user_id` 都有值且相同）不清除。
  Android 上要搭配 core `2.16.0`（原生 `4.34.0` 才送 `external_user_id`）；搭配舊 core 時，重複登入同一會員也會被當成換人而清除。

## [1.18.2] - 2026-11-24

> **純 metadata 版號 bump，零內容變動。** peer `livebuy-react-native` `^2.15.0` → `^2.15.1`（`check-ui-package-versions.sh` 要求精確對齊）。

## [1.18.1] - 2026-11-23

> **純 metadata 版號 bump，零內容變動。** peer `livebuy-react-native` `^2.14.1` → `^2.15.0`（`check-ui-package-versions.sh` 要求精確對齊）。

## [1.18.0] - 2026-11-23

> **view-model，minor，無 BREAKING（只新增 `DefaultPlayerTemplate.handleBidPlaceResult`）。** peer 升為 `livebuy-react-native` `^2.14.1`
> （同批發版）；`livebuy-react-native-reference-ui` `1.19.1` 的 peer `^1.17.0` 已涵蓋本版，不需另發。
> **驗證範圍**：`tsc --noEmit`、`npx jest`（717）通過，`livebuy-react-native-reference-ui` jest 3238 通過，經獨立驗收。**未經模擬器與真機實測。**

### Added

- `DefaultPlayerTemplate.handleBidPlaceResult(params)`：接收 core `BID_PLACE_RESULT`（由 `TemplateAttachment` 自動路由）。

### Fixed

- **聊天室「關鍵字+數量」下標沒有「已加入搶購」提示**（`keyword-bid-result-toast-rn-template`）：關鍵字下標由原生 core 在背景送出，
  view-model 以前只在按鈕下標設定下標結果。現在對 `is_keyword` 為真的結果設定 `bidOutcome`，drop-in 顯示與按鈕下標相同的提示；
  按鈕下標事件與換片後才到的舊結果忽略。
- **直播中商品資料刷新沒有即時反映到 view-model**（`product-overlay-content-diff-rn-template`）：ProductOverlay 快照原本只在商品
  id 清單或介紹中商品改變時才更新，core 每 5 秒帶回的下標數、庫存、售完等欄位變動被丟掉——搶購場下標後重開商品明細看不到
  「正在等待結果...」，庫存與「已售完」也不會即時更新。現改為依商品完整內容判斷變更；內容相同的刷新仍不通知。與 iOS／Android／
  Flutter 同批。

## [1.17.1] - 2026-11-23

> **view-model，patch，無 BREAKING、公開 API 不變。** peer 維持 `livebuy-react-native` `^2.14.0`；`livebuy-react-native-reference-ui`
> `1.19.1` 的 peer `^1.17.0` 已涵蓋本版，不需另發。
> **驗證範圍**：`tsc --noEmit`、`npx jest`（704）通過，`livebuy-react-native-reference-ui` jest 3238 通過，經獨立驗收。
> **未經模擬器與真機實測。**

### Fixed

- **drop-in 一般加購成功後商品明細不會自動收起、要手動按 ✕**（`cart-add-success-close-detail-rn-template`）：成功時
  `DefaultPlayerTemplate` 一併收起商品明細（從商品清單進入的回到清單），對齊設計稿與網頁前台、與 iOS／Android／Flutter 相同。
  加購失敗、需登入、30 秒內重複加購保持開啟；不自動開購物車、不派 `VIEW_CART`。自繪畫面、假設成功後 `productDetailState`
  仍在的 host 需調整。

## [1.17.0] - 2026-11-22

> **view-model，minor，無 BREAKING。** peer `livebuy-react-native` `^2.13.0` → `^2.14.0`。
> **驗證範圍**：`npx jest` 通過；iOS／Android 模擬器實測加入購物車成功。**未經真機實測。**

### Added

- `handleChannelShopId(shopId)`（template 與 attachment 皆有）：餵入當前頻道商家 id（`rn-add-to-cart-channel-shop-id-template`）。

### Fixed

- **drop-in 加入購物車一律失敗**（`rn-add-to-cart-default-requester-template`）：預設加購 requester 之前直接 reject
  「addToCartRequester not wired」，host 也收不到 `CART_ADD_REQUEST`。現在預設呼叫 `LivebuySDK.addToCart`，與 iOS／Android／Flutter 相同。
  商家 id 依序取：當前頻道商家 id（非空）→ `configure()` 的 `shopId` → 都沒有就 reject、不呼叫 core。host 自己注入的 requester 與
  `hostOwnsCart` 行為不變。

## [1.16.0] - 2026-11-21

> **view-model，minor。** peer `livebuy-react-native` `^2.12.2` → `^2.13.0`。
> **驗證範圍**：`npx jest` 通過。**未經真機實測。**

### Added

- **搶購下標**（`live-bid-rn-template`，對齊 iOS／Android view-model）：搶購場直播中 `addToCart()` 改呼叫下標（預設接
  `LivebuySDK.placeBid`），結果寫入 `bidOutcome`；商品明細新增 `bidWaiting`、`limitNum`、`buyButtonHidden`，有限購時數量上限為
  `min(庫存, limitNum)`；直播管家搶購場沒有搶購關鍵字的商品隱藏購買鈕；得標視窗狀態 `bidWon`，`confirmBidWin()` 確認全部後關閉、
  `dismissBidWon()` 只關閉。非搶購場、非直播中行為不變。

## [1.15.2] - 2026-10-16

> **純 metadata 版號 bump，零內容變動。** peer `livebuy-react-native` `^2.12.1` → `^2.12.2`（`check-ui-package-versions.sh` 要求精確對齊）。

## [1.15.1] - 2026-10-16

> **純 metadata 版號 bump，零內容變動。** peer `livebuy-react-native` `^2.12.0` → `^2.12.1`（`check-ui-package-versions.sh` 要求精確對齊）。

## [1.15.0] - 2026-10-16

> **view-model，minor，無 BREAKING。** peer `livebuy-react-native` 由 `^2.11.0` 提高到 `^2.12.0`。

### Changed

- **聊天改用原生組好的句子**（`chat-composed-text-rn-template`）：聊天 feed、活動 toast、回放留言的文字改讀 `composed_text` /
  `composed_name` / `composed_reply`，缺時退回原本的 `text` / `name` / `reply`（後端未上線前畫面不變）。feed item 公開形狀不變。

## [1.14.0] - 2026-10-15

> **純 metadata 版號 bump，零內容變動。** 因 core minor 到 `2.11.0`，`peerDependencies.livebuy-react-native`
> 由 `^2.10.0` 追新為 `^2.11.0`（`check-ui-package-versions.sh` 要求精確對齊）。

### Changed

- peer `livebuy-react-native` `^2.10.0` → `^2.11.0`。⚠️ 升到 ui `1.14.0` 的 host 需同時把 core 升到 `2.11.0`
  （進而需要原生 iOS／Android `4.29.0`；CocoaPods host 的 `LivebuySDK` `:podspec =>` URL 必須指向
  `v4.29.0`（或更新）的 release，詳見 `livebuy-react-native` `2.11.0` 的 CHANGELOG）。

## [1.13.0] - 2026-10-14

> **純 metadata 版號 bump，零內容變動。** 因 core minor 到 `2.10.0`，`peerDependencies.livebuy-react-native`
> 由 `^2.9.2` 追新為 `^2.10.0`（`check-ui-package-versions.sh` 要求精確對齊）。

### Changed

- peer `livebuy-react-native` `^2.9.2` → `^2.10.0`。⚠️ 升到 ui `1.13.0` 的 host 需同時把 core 升到 `2.10.0`
  （進而需要原生 iOS／Android `4.28.0`；以 CocoaPods 消費的 host，Podfile 的 `LivebuySDK` `:podspec =>` URL
  必須指向 `v4.28.0`（或更新）的 release，詳見 `livebuy-react-native` `2.10.0` 的 CHANGELOG）。

## [1.12.2] - 2026-10-02

> **純 metadata 版號 bump，零內容變動。** 因 core patch 到 `2.9.2`，`peerDependencies.livebuy-react-native`
> 由 `^2.9.1` 追新為 `^2.9.2`（`check-ui-package-versions.sh` 要求精確對齊），版號 bump 一個 patch。
> ⚠️ 升到 ui `1.12.2` 的 host 需同時把 core 升到 `2.9.2`。

## [1.12.1] - 2026-10-02

> **純 metadata 版號 bump，零內容變動。** `livebuy-react-native-ui` 本身無程式碼異動；因 core
> （`livebuy-react-native`）patch 到 `2.9.1`（`rn-android-bridge-core-pin-4-26-0`），
> `peerDependencies.livebuy-react-native` 隨之從 `^2.9.0` 追新為 `^2.9.1`
> （`check-ui-package-versions.sh` 硬性要求精確對齊），版號 bump 一個 patch（比照 `1.11.2` 先例）。
> ⚠️ 升到 ui `1.12.1` 的 host 需同時把 core 升到 `2.9.1`。

## [1.12.0] - 2026-09-29

> **minor，含行為變更。** `peerDependencies.livebuy-react-native` 下限升為 `^2.9.0`（使用新 core 符號
> `dispatchAuthRequired` / `registerPendingRetry`），請先升 core 再升 ui。

### Changed

- **drop-in 主動加購登入閘**（`requireLoginForAddToCart` 且訪客點加購；`rn-cart-add-proactive-gate-retry-token-template`）：
  由「只設本地旗標、不派發」改為註冊 retry 並派發 `AUTH_REQUIRED(cart_add)` 帶 `retry_token`。
  **行為變更**：原本 host 的 `AUTH_REQUIRED` listener 收不到此次攔截，現在會收到，host 可於登入後以
  `retryPendingAction(retry_token)` 重試。

## [1.11.2] - 2026-09-29

> **純 metadata 版號 bump，零內容變動。** 本輪 `livebuy-react-native-ui` 本身無程式碼異動；因
> core（`livebuy-react-native`）minor bump 到 `2.8.0`（`rn-release-prep-v2-8-0`），
> `peerDependencies.livebuy-react-native` 隨之從 `^2.7.1` 追新為 `^2.8.0`
> （`check-ui-package-versions.sh` 硬性要求精確對齊，即使 caret range 本來就涵蓋 `2.8.0`），
> 版號 bump 一個 patch（無內容變動，比照 `1.11.1` 純 metadata 先例）。

## [1.11.1] - 2026-09-25

> **純 metadata 版號 bump，零內容變動。** 本輪 `livebuy-react-native-ui` 本身無程式碼異動；因
> core（`livebuy-react-native`）patch bump 到 `2.7.1`（`rn-android-bridge-core-pin-4-23-0`），
> `peerDependencies.livebuy-react-native` 隨之從 `^2.7.0` 追新為 `^2.7.1`
> （`check-ui-package-versions.sh` 硬性要求精確對齊，即使 caret range 本來就涵蓋 `2.7.1`），
> 版號比照前一輪慣例 bump 一個 patch。

## [1.11.0] - 2026-09-25

> **純 metadata 版號 bump，零內容變動。** 本輪 `livebuy-react-native-ui` 本身無程式碼異動；因
> core（`livebuy-react-native`）bump 到 `2.7.0`，`peerDependencies.livebuy-react-native` 隨之
> 從 `^2.6.0` 追新為 `^2.7.0`（`check-ui-package-versions.sh` 硬性要求精確對齊），版號比照
> `livebuy-react-native-reference-ui` 同步 lockstep 至 `1.11.0`。

## [1.10.0] - 2026-09-23

> **純 metadata 版號 bump，零內容變動。** 本輪 `livebuy-react-native-ui` 本身無程式碼異動；因
> core（`livebuy-react-native`）bump 到 `2.6.0`，`peerDependencies.livebuy-react-native` 隨之
> 從 `^2.5.1` 追新為 `^2.6.0`（`check-ui-package-versions.sh` 硬性要求精確對齊），版號比照
> `livebuy-react-native-reference-ui` 同步 lockstep 至 `1.10.0`。

## [1.9.1] - 2026-09-21

> **純 metadata 版號 bump，零內容變動。** 本輪 `livebuy-react-native-ui` 本身無程式碼異動；因
> core（`livebuy-react-native`）bump 到 `2.5.1`，`peerDependencies.livebuy-react-native` 隨之
> 從 `^2.5.0` 追新為 `^2.5.1`（`check-ui-package-versions.sh` 硬性要求精確對齊），版號一併
> patch bump 以承載這個 metadata 變動。

## [1.9.0] - 2026-09-20

> **minor，零 BREAKING。** 自 `1.8.0` 以來累積 2 個內容 commit。

### Added

- **MiniCartPeek 原價劃線，template 收尾**（`vod-now-introducing-original-price-template-rn`）：
  `LBMiniCartPeek` 新增 additive 欄位 `originalPriceShow`，parity iOS/Android 已完成、Flutter
  待補。
- **`beginScrub()`/`endScrub()` 純轉發**（`rn-vod-scrub-seek-tolerance-template`）：
  `DefaultPlayerTemplate`/`TemplateAttachment` 新增轉發，比照既有
  `togglePlayPause`/`seek`/`seekBy` 模式——template 不持有 player ref，由 host 在 attach 時注入
  `requestBeginScrub`/`requestEndScrub`。

## [1.8.0] - 2026-09-13

> **minor，零 BREAKING。** 自 `1.7.0` 以來累積 2 個內容 commit，跟進 core 層的加購登入閘與回放
> 聊天室主播身分判斷修復。

### Added

- **加購前本地攔截未登入使用者，template 收尾**（`rn-add-to-cart-login-gate-template`）：
  `DefaultTemplate.addToCart()` 新增本地檢查，重用既有 `addToCartNeedsLogin` 呈現路徑，parity
  iOS/Android。

### Fixed

- **`replayChatRow` 改 `kind` 優先判斷主播身分**（`fix-rn-comment-kind-wire-priority-template`），
  parity iOS/Android/Flutter。

## [1.7.0] - 2026-09-11

> **minor，非 BREAKING。** 自 `1.6.0` 以來累積 9 個內容 commit（另 5 個 sample/git-housekeeping/
> 被後續 commit 取代的中間態不列入），template 層補齊多項 channel 衍生欄位與缺口修復。

### Added

- **`attachPlayerTemplate` 新增 `queryIsMuted` host-wired 查詢選項**
  （`mute-preference-persist-across-session-rn-template`）：正確反映所包覆原生 Player 的實際
  持久化靜音狀態，取代先前恆為 unmuted 種子；省略時行為與改動前完全相同。
- **頻道載入當下立即轉發公告文字**（`rn-live-announce-immediate-display-template`），不必等待
  首輪 poll。
- **頻道載入時機補衍生 `chatEnabled`/`guestEditAvailable`**（`rn-rail-enablement-channel-derive-template`）。
- **`PlayerHeaderState` 暴露 `isFlashSale` 旗標**（`channel-flash-sale-flag-template-rn`），
  parity iOS/Android/Flutter。
- **加入活動列訊息改顯示自帶主播名稱**（`event-join-streamer-name-template-rn`）。
- **商品照片載入體驗優化**（`rb-rn-product-image-loading-polish`）：提早 prefetch + 淡入轉場 +
  佔位色改中性灰，parity iOS/Android/Flutter。

### Fixed

- **換片重置補上 `loadingCover`**（`rn-loadingcover-reset-on-video-switch-template`），避免殘留
  上一支影片封面。
- **換片切回已造訪影片時正確還原聊天/活動 feed 快取**（`chat-history-video-switch-cache-rn`），
  parity iOS/Android。
- **聊天訊息相鄰輪 poll resend 重複顯示修復**（`rn-chat-push-id-dedupe-template`），parity
  iOS/Android/Flutter。

## [1.6.0] - 2026-09-08

> **minor，非 BREAKING。** 自 `1.5.0` 以來累積 4 個 commit，template 層新欄位與缺口修復。

### Added

- **`loadingCover` 欄位 + `applyLoadingCover` host-fed setter**（`player-loading-cover-
  background-template-rn`）——channel 封面圖的 view-model 層落地，parity 既有 `applyRestriction`
  形狀（本輪 reference-ui 套件同步接線出像素，見 `livebuy-react-native-reference-ui` CHANGELOG）。

### Fixed

- **補推導 `guestEditAvailable`**（`guest-edit-available-poll-derive-template-rn`）——poll 訊息
  的訪客可編輯狀態旗標此前恆為 `false`，現正確從輪詢回應推導。
- **上下滑手勢切換相鄰影片修復**（`rn-swipe-nav-wiring-template`）——`TemplateAttachment` 此前
  未接線 `handleNavTargets`，導致上下滑動完全無法切換到相鄰影片；現已修復。
- **商品清單置頂邏輯排除純 VOD**（`rn-vod-product-list-introducing-order-exclude-vod-template`）
  ——「介紹中商品置頂」邏輯此前誤套用到純點播（非直播回放）情境，現已排除，parity iOS。

## [1.5.0] - 2026-09-07

> **minor，非 BREAKING。** 自 `1.4.1` 以來累積 1 個 commit，template 層新行為。

### Added

- **VOD/回放時介紹中商品置頂到最前**（`rn-vod-product-list-introducing-order-template`）——
  商品列表 sheet 在回放/VOD 情境下，介紹中商品自動排到最前面，parity Android/iOS/Flutter。

## [1.4.1] - 2026-09-04

> **Patch，含 1 項新增 optional method（additive、非 BREAKING）。** 同一輪 xsmartlive 回報的
> template 層對應修復——見 `livebuy-react-native-reference-ui@1.4.2` 的完整脈絡。

### Added

- **`attachPlayerTemplate()` 回傳的 `PlayerTemplateAttachment` 新增公開方法
  `handleEvent(event: LBSdkEvent): void`**（additive）——把傳入的原始 SDK 事件轉發進這個
  attachment 的內部事件路由，與其自己經 core `registerListener` 收到同一份事件時的處理完全
  等價。僅加在 `PlayerTemplateAttachment`，`WidgetTemplateAttachment` 不提供對應方法（其內容
  經 host-fed typed 方法灌入，不經統一事件通道）。呼叫端 MUST 保證同一事件對同一 attachment
  恰好送達一次（見套件內 doc-comment）。

## [1.4.0] - 2026-09-03

> 這是 `livebuy-react-native-ui`（template / view-model 層）套件自其 `1.3.0` 首次真實發版以來
> 累積的內容。**無 BREAKING**，純新增。

### Added

- **曝露完整進行中活動清單＋分頁索引（`DefaultTemplate`）** — 反轉舊版「只取第一筆活動」決策，
  供 reference-ui 消費繪製分頁 UI（見 `livebuy-react-native-reference-ui@1.4.0`）。
- **活動入口切換影片立即隱藏＋換片還原快取** — 換片時活動入口立即隱藏，換回原片時從快取還原
  顯示狀態。

## [1.3.0] - 2026-09-01

### Added

First real release of the `livebuy-react-native-ui` mirror repository. Default template
(view-model) layer for the Livebuy React Native SDK — zero-pixel state/behavior logic that binds
`livebuy-react-native`'s headless core to a pixel-rendering layer (see
`livebuy-react-native-reference-ui` for Livebuy's own drop-in pixel implementation, or bring your
own).
