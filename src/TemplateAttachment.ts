import { DefaultPlayerTemplate, DefaultWidgetTemplate, composedOr } from './DefaultTemplate';
import { LivebuyUI } from './LivebuyUI';
import type { LBUIOptions } from './LBUIOptions';
import { ActivityTier } from './ActivityFeed';
import type { RequestAwardClaimWithContact } from './AwardClaimFlow';
import type { ChangeListener, Unsubscribe } from './ChangeEmitter';
import type { GoodsTrackingSetter } from './GoodsTracking';
import type { EndScreenNavRow, EndScreenHotRow } from './MomentState';
import type { LBSideRailEnablement } from './OperationRail';
import { LBInfoPanelTab } from './InfoTab';
import type { CartAddRequester } from './ProductSheet';
import type { BidConfirmRequester, BidRequester } from './LiveBid';
import type { LBWidgetSnapshot, LBWidgetSettingsInput } from './WidgetContent';
import type {
  SDKConfig,
  LBSdkEvent,
  LBEventHandler,
  LBWinner,
  LBProduct,
  LBReplayChatComment,
  LBModerationConfig,
} from 'livebuy-react-native';
import type { ModerationService, ModerationTermsStore, OwnAuthorProbe } from './Moderation';

// MARK: - livebuy-ui-event-wiring-template — RN attach wiring (design D3)
//
// On iOS / Android the template layer owns the native Player instance and must
// attach at instantiate time via a core `onInstantiate` hook, using **two
// routes** (typed callbacks for full objects + an auxiliary unified listener
// for notification-only events). React Native is different: the native Player
// is wrapped by the bridge and the JS template layer cannot hold it directly.
// Instead, the bridge exposes a SINGLE unified event channel (`registerListener`
// in `LivebuyEvents.ts`) that multiplexes every SDK event. So the RN template
// has NO two-route problem — it subscribes the unified listener once and routes
// each event by `eventName` to the Default template handlers.
//
// Attach timing (D3): host mounts the player component -> `attachPlayerTemplate`.
// Unmount: call the returned unsubscribe (mirrors the core `registerListener`
// contract, which returns an unsubscribe function).
//
// Event routing parity with the iOS pilot (`TemplateAttachment.swift`):
//   PRODUCT_CLICK     -> handleProductTap        (route A on native; here unified)
//   POLL_RECEIVED     -> handlePollReceived + activity/live-end derivation
//   VIDEO_STATE_CHANGE-> handlePlayerStateChange
//   DISMISS_REQUEST   -> handleDismissRequest    (route B on native)
//   WIN_RECEIVED      -> handleWinReceived       (route B on native; §5.1 owns UI)
// Every other event is left to the host's own listener — never double-handled.

/**
 * The core unified-listener subscription API (`registerListener` in
 * `LivebuyEvents.ts`): install a handler for ALL SDK events; returns an
 * unsubscribe function. Declared locally (structurally identical to the core's
 * export) so this module avoids a top-level *value* import of
 * `livebuy-react-native`, which would pull the real `react-native` flow runtime
 * into jest. The real implementation is lazy-required at attach time (see
 * `defaultRegisterListener`).
 */
export type RegisterListener = (handler: LBEventHandler) => () => void;

/**
 * Lazy bridge to the core `registerListener`. The value import of
 * `livebuy-react-native` pulls in `NativeModules`, which is unavailable in
 * node/jest. Tests inject a fake `registerListener` and never reach this; only
 * a real RN runtime evaluates it (same seam as DefaultTemplate's opener).
 */
const defaultRegisterListener: RegisterListener = (handler) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { registerListener } = require('livebuy-react-native');
  return registerListener(handler);
};

/**
 * Unified event names this template routes. Values are identical to the core
 * `LBEvents` constants (each event's value equals its key); declared locally to
 * keep this module free of a top-level value import (see `RegisterListener`).
 */
const ROUTED = {
  PRODUCT_CLICK: 'PRODUCT_CLICK',
  POLL_RECEIVED: 'POLL_RECEIVED',
  VIDEO_STATE_CHANGE: 'VIDEO_STATE_CHANGE',
  DISMISS_REQUEST: 'DISMISS_REQUEST',
  WIN_RECEIVED: 'WIN_RECEIVED',
  // reconcile-activity-notification-contract-template §4 — result-state model.
  AWARD_CLAIM_RESULT: 'AWARD_CLAIM_RESULT',
  // auth-gate-template-state — auth-gate + identity-label view-models.
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  AUTH_STATE_CHANGED: 'AUTH_STATE_CHANGED',
  // await-toggle-and-notice-tab-template-state — authoritative goods-tracking
  // dual-switch corrections (goods-await-notice-endpoints-core §5.2). The core
  // dispatches these once the /sdk/goods/await · /sdk/goods/notice write
  // completes; the template corrects its optimistic flag from the broadcast.
  AWAIT_GOODS_CHANGED: 'AWAIT_GOODS_CHANGED',
  NOTICE_GOODS_CHANGED: 'NOTICE_GOODS_CHANGED',
  // player-chrome-template — heart-burst tick source. The unified `VIDEO_LIKE`
  // event (analytics-style, snake_case wire `{ video_id }`, design D6 / R5) fires
  // once per real like success; the side-rail bumps a monotonic burst tick so the
  // host plays the heart animation. The template NEVER fires like itself.
  VIDEO_LIKE: 'VIDEO_LIKE',
  // activity-feed-clear-on-video-switch parity — core dispatches VIDEO_SWITCH on a
  // real video change ({ from_video_id, to_video_id }); the template resets the
  // per-video-session state so the next video starts clean.
  VIDEO_SWITCH: 'VIDEO_SWITCH',
  // restriction-gate-template parity — core dispatches VIDEO_OPEN on channel-apply
  // ({ video_id, title, is_restriction }); the template derives `isRestricted` from
  // the soft display-gate flag (RN has NO ingestChannel, so this is the channel feed).
  VIDEO_OPEN: 'VIDEO_OPEN',
  // rn-replay-chat-history-reveal-template — replay (finished-live VOD) entry
  // one-shot notification carrying the currently-revealed history-comment prefix
  // (parity iOS `onReplayChatRevealed` / Android). Routed into the merged feed via
  // `DefaultPlayerTemplate.handleReplayChatRevealed`.
  CHAT_HISTORY_LOADED: 'CHAT_HISTORY_LOADED',
  // live-bid-rn-template — 得標通知（ordered / failed）→「恭喜搶購成功」視窗狀態（template.bidWon）。
  BID_WON: 'BID_WON',
  // keyword-bid-result-toast-rn-template — 聊天關鍵字下標結果 → template.bidOutcome（與按鈕下標相同提示）。
  BID_PLACE_RESULT: 'BID_PLACE_RESULT',
  // sdk-comment-moderation-rn-template — config 刷新 → 更新 moderation 入口旗標（template.moderation）。
  SDK_CONFIG_REFRESHED: 'SDK_CONFIG_REFRESHED',
  // comment-moderation-own-comment-rn-template — 自己送出留言成功（原生 core 已記下作者鍵）→ 重查自己的作者鍵。
  VIDEO_COMMENT: 'VIDEO_COMMENT',
} as const;

/**
 * Decode the unified `WIN_RECEIVED` payload (native shape
 * `{ id, event_id, title, award_type, award_name, award_code }`) into an
 * `LBWinner` (post LBWinner rename: event_id / title). The pre-i18n display
 * `text` is composed identically to native showWin (`"{title} - {award.name}"`),
 * kept as a single string (NOT split into fields).
 */
function decodeWinner(params: Record<string, unknown>): { winner: LBWinner; text: string } {
  const title = typeof params.title === 'string' ? params.title : '';
  const awardName = typeof params.award_name === 'string' ? params.award_name : '';
  const winner: LBWinner = {
    id: typeof params.id === 'string' ? params.id : String(params.id ?? ''),
    eventId: typeof params.event_id === 'number' ? params.event_id : 0,
    title,
    award: {
      type: typeof params.award_type === 'string' ? params.award_type : '',
      code: typeof params.award_code === 'string' ? params.award_code : '',
      name: awardName,
    },
  };
  return { winner, text: `${title} - ${awardName}` };
}

/**
 * rn-replay-chat-history-reveal-template — decode the unified `CHAT_HISTORY_LOADED`
 * payload's `comments` field (native shape: array of `{ text, name, color, reply,
 * reply_color, time, kind }`) into `LBReplayChatComment[]`. Defensive/tolerant: a
 * non-array `comments` decodes to `[]`; each element's fields are individually
 * type-checked, a missing/wrong-typed field falls back to `''` (parity with the
 * other `routeEvent` cases' lenient decoding, e.g. `decodeWinner`). Never throws.
 *
 * fix-rn-replay-chat-progressive-reveal-template — currently UNUSED in production:
 * `ROUTED.CHAT_HISTORY_LOADED` no longer calls this (see that case's comment for why).
 * Kept for the future correct caller (once the RN native bridge forwards the
 * progressive `onReplayChatRevealed` seam) to reuse — the field decode shape is
 * unrelated to which event drives it.
 *
 * `kind` (`fix-rn-comment-kind-wire-priority-core`) is decoded here purely to keep this
 * dead-but-kept helper's return type structurally assignable to `LBReplayChatComment`
 * (now a required field there) — additive `str()` fallback, no behavioral change since
 * this function has no caller.
 */
function decodeReplayChatComments(comments: unknown): LBReplayChatComment[] {
  if (!Array.isArray(comments)) return [];
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  return comments.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      text: str(r?.text),
      name: str(r?.name),
      color: str(r?.color),
      reply: str(r?.reply),
      reply_color: str(r?.reply_color),
      time: str(r?.time),
      kind: str(r?.kind),
      // chat-composed-text-rn-template — keep the native-core-composed keys when present as strings
      // (absent / wrong-typed → omitted, so `composedOr` falls back to text / name / reply).
      ...(typeof r?.composed_text === 'string' ? { composed_text: r.composed_text } : {}),
      ...(typeof r?.composed_name === 'string' ? { composed_name: r.composed_name } : {}),
      ...(typeof r?.composed_reply === 'string' ? { composed_reply: r.composed_reply } : {}),
    };
  });
}

/**
 * Derive `chatEnabled`/`guestEditAvailable` from raw channel fields (`liveStatus`
 * + `guestComment`). This is the SINGLE source of this formula — both the
 * `POLL_RECEIVED` case below AND the channel-load-time `handleChannelRailInfo`
 * forwarder (rn-rail-enablement-channel-derive-template) call this, so the two
 * call sites can never drift into two different formulas.
 *
 * `chatEnabled = liveStatus === 1 && guestComment === 1`; `guestEditAvailable =
 * guestComment === 1` — DELIBERATELY narrower than `chatEnabled` (no `liveStatus`
 * gate), mirroring iOS `DefaultPlayerTemplate.ingestChannel`'s formula for this
 * flag (guest-edit-available-poll-derive-template-rn).
 */
export function deriveChatRailFlags(
  liveStatus: number,
  guestComment: number,
): { chatEnabled: boolean; guestEditAvailable: boolean } {
  return {
    chatEnabled: liveStatus === 1 && guestComment === 1,
    guestEditAvailable: guestComment === 1,
  };
}

/**
 * Invoke `fn` with the display text of each row in a poll bucket array.
 *
 * chat-composed-text-rn-template — display text = the native-core-composed `composed_text` when it
 * is a string, else the backend `text` (see {@link composedOr}); a row with neither is skipped
 * (same as before for rows without `text`).
 */
function forEachText(bucket: unknown, fn: (text: string) => void): void {
  if (!Array.isArray(bucket)) return;
  for (const row of bucket) {
    const text = composedOr(row, 'text');
    if (typeof text === 'string') fn(text);
  }
}

/** Optional injection seam so unit tests can drive a fake template / listener. */
export interface AttachPlayerTemplateOptions {
  sdkConfig: SDKConfig;
  hostOptions?: LBUIOptions | null;
  onDismiss?: () => void;
  /**
   * §3 — player-bound award-claim action. The host wires the player ref's
   * `requestAwardClaim(winner, contact)`; the contact carries the user-entered email
   * built by `DefaultPlayerTemplate.submitAwardClaim(winner, email)`
   * (win-claim-email-submit-rn-template — closing the EMAIL-LESS trap: the core's
   * default claim path requires `email`, so a contact-less wiring makes every
   * non-intercepted built-in claim fail without even calling the API). The host MUST
   * forward the second argument (`(winner, contact) => ref.requestAwardClaim(winner,
   * contact)`); a 1-arity callback still type-checks but silently drops the email.
   * When omitted, `submitAwardClaim` is a safe no-op (the in-flight state machine
   * still runs).
   */
  requestAwardClaim?: RequestAwardClaimWithContact;
  /**
   * Player-bound event-join action. The host wires the player ref's
   * `requestEventJoin` (core emits `eventJoinIntent`). When omitted, `joinEvent`
   * still marks the item optimistically but performs no core call.
   */
  requestEventJoin?: (eid: number, keyword: string) => void;
  /**
   * auth-gate-template-state — player-bound guest-rename action. The host wires
   * the player ref's rename exit (emits `GUEST_NAME_EDIT_REQUEST`; passthrough,
   * non-navigation, no auto-PiP). When omitted, `requestGuestNameEdit` is a safe
   * no-op. Forwarded here so the documented host accessor wires it (parity with
   * `requestEventJoin` — past review caught this exact forward being missed).
   */
  requestGuestNameEdit?: () => void;
  /**
   * await-toggle-and-notice-tab-template-state — goods-tracking toggle
   * delegates. The Default template delegates `toggleAwait` / `toggleNotice` to
   * `LivebuySDK.setAwaitGoods` (type=1) / `setNoticeGoods` (type=2) (the template
   * NEVER builds HTTP). When omitted, the template uses the lazy-required core
   * methods. Injectable so unit tests capture the delegated calls with a fake.
   * Forwarded here so the documented host accessor wires them (parity with
   * `requestEventJoin` / `requestGuestNameEdit`).
   */
  setAwaitGoods?: GoodsTrackingSetter;
  setNoticeGoods?: GoodsTrackingSetter;
  /**
   * product-sheet-stack-template — route-B add-to-cart requester. The Default
   * template delegates `addToCart()` to `LivebuySDK.addToCart` (route B → the
   * `LBCartResult`; the template NEVER builds HTTP). Optional override: when
   * omitted, the template's default requester calls core `LivebuySDK.addToCart`
   * with the current channel's shop id (`handleChannelShopId`), else the configured
   * one (`LivebuySDK.currentShopId()`), and rejects without a bridge call when there
   * is neither (rn-add-to-cart-default-requester-template /
   * rn-add-to-cart-channel-shop-id-template).
   * A host-injected requester replaces the default. Forwarded here so the
   * documented host accessor wires it (parity with `requestEventJoin` /
   * `setAwaitGoods` — past review caught this exact forward being missed).
   */
  addToCartRequester?: CartAddRequester;
  /**
   * rn-add-to-cart-login-gate-template — login-state / policy providers consulted
   * by `DefaultPlayerTemplate.addToCart()` before delegating to `addToCartRequester`.
   * The Default template's own constructor already defaults these to the
   * lazy-required `LivebuySDK.isLoggedIn` / `LivebuySDK.isRequireLoginForAddToCartEnabled`
   * (same seam as `addToCartRequester`'s default) — this option is a pure forward for
   * a host-supplied override, parity with `addToCartRequester` above. Injectable so
   * unit tests capture / stub the delegated reads with a fake (no native bridge).
   */
  isLoggedInProvider?: () => Promise<boolean>;
  requireLoginForAddToCartProvider?: () => boolean;
  /** rn-cart-add-proactive-gate-retry-token-template — pure forward; template defaults to LivebuySDK.*. */
  registerPendingRetryProvider?: (action: () => void) => string;
  dispatchAuthRequiredProvider?: (
    triggerAction: string,
    opts?: { videoId?: string; retryToken?: string },
  ) => Promise<boolean>;
  /**
   * product-sheet-stack-template — host-takeover (route A `CART_ADD_REQUEST`)
   * flag. When the host takes over add-to-cart, the template MUST NOT delegate
   * route B (avoid the double-write). Defaults to false (template owns route B).
   */
  hostOwnsCart?: boolean;
  /**
   * live-bid-rn-template — 搶購場直播中 `addToCart()` 的下標 requester / 得標視窗「確定」的確認
   * requester。template 自己已預設接 lazy-required `LivebuySDK.placeBid` / `LivebuySDK.confirmBidWin`；
   * 這兩個欄位是 host 覆寫用的純轉送（parity `addToCartRequester`）。測試注入 fake。
   */
  bidRequester?: BidRequester;
  bidConfirmRequester?: BidConfirmRequester;
  /**
   * sdk-comment-moderation-rn-template — 留言檢舉 / 封鎖的 core 呼叫縫、條款同意紀錄與 config provider。
   * template 自己已預設接 lazy-required `LivebuySDK` 的四個動作 / `NativeModerationTermsStore`（條款同意讀寫 core
   * 裝置層級 API，重啟後保留；原生缺方法時降級為記憶體）/ 建構時 `sdkConfig`；這三個欄位是 host / 測試覆寫用的純轉送
   * （parity `bidRequester`），注入的 `moderationTermsStore` 優先。
   */
  moderationService?: ModerationService;
  moderationTermsStore?: ModerationTermsStore;
  moderationConfigProvider?: () => LBModerationConfig | undefined;
  /**
   * comment-moderation-own-comment-rn-template — 「自己的留言不可長按」的判斷縫。template 自己已預設對 core
   * `LivebuySDK.isOwnAuthorKey` 做非同步探測並快取；這兩個欄位是 host / 測試覆寫用的純轉送。
   */
  isOwnAuthor?: (author: string | undefined) => boolean;
  ownAuthorProbe?: OwnAuthorProbe;
  /**
   * comment-moderation-adjustments-rn-template — 條款模式的讀取縫。template 自己已預設每次決定時讀 core
   * `LivebuySDK.getModerationTermsMode()`；這個欄位是 host / 測試覆寫用的純轉送。
   */
  moderationTermsModeProvider?: () => 'sdkManaged' | 'hostManaged';
  /**
   * product-sheet-stack-template / view-cart-event-rn-template — cart CTA
   * 「開啟購物車」passthrough. The template does NOT own the checkout page; the
   * host wires this to the player ref's `requestViewCart(productId)` (emit
   * `VIEW_CART`, notification / non-navigation / no auto-PiP). `productId` is the
   * current product detail's id (詳情頁 CTA) or `undefined` (列表底部 CTA, so the
   * core seam omits the `product_id` key). Parity with `requestGuestNameEdit` /
   * `loadVideo` — a player-bound action the host wires.
   */
  onOpenCart?: (productId?: string) => void;
  /**
   * swipe-navigate-rn-template — injected adjacent-video loader. The host wires
   * the player ref's `load(videoId)` (the RN template holds no player ref —
   * parity with `requestEventJoin` / `requestAwardClaim`). The template's
   * `navigateToPrev()` / `navigateToNext()` delegate to it; when omitted those
   * forwarders are safe no-ops. Forwarded here so the documented host accessor
   * wires it (parity with the other player-bound action injections).
   */
  loadVideo?: (videoId: string) => void;
  /**
   * rn-vod-playback-progress-template — injected VOD control requesters. The
   * host wires the player ref's `togglePlayPause()` / `seek(seconds)` /
   * `seekBy(delta)` (RN core bridge, `rn-vod-playback-progress-core`); the RN
   * template holds no player ref (parity with `loadVideo` /
   * `requestEventJoin`). The returned handle's `togglePlayPause()` / `seek()` /
   * `seekBy()` delegate to these; when omitted those forwarders are safe
   * no-ops. Pure forwarders — the scrub gate (`vodScrubAllowed`) already lives
   * client-side in the core bridge, so this seam MUST NOT redo gating.
   */
  requestTogglePlayPause?: () => void;
  requestSeek?: (seconds: number) => void;
  requestSeekBy?: (delta: number) => void;
  /**
   * rn-vod-scrub-seek-tolerance-template — injected Android-only
   * drag-to-scrub precision hint requesters. The host wires the player
   * ref's `beginScrub()` / `endScrub()` (RN core bridge,
   * `rn-vod-scrub-seek-tolerance-core`); same architecture as
   * `requestTogglePlayPause` (the RN template holds no player ref). The
   * returned handle's `beginScrub()` / `endScrub()` delegate to these; when
   * omitted those forwarders are safe no-ops — the natural state on iOS
   * hosts, which have no matching core capability to inject. Pure
   * forwarders — MUST NOT trigger any seek or redo gating.
   */
  requestBeginScrub?: () => void;
  requestEndScrub?: () => void;
  /**
   * mute-preference-persist-across-session-rn-template — host-wired query for the
   * wrapped native Player's actual current mute state (parity `loadVideo` /
   * `requestSeek` — the RN template holds no player ref, so a player-bound query
   * is injected by the host, which does: `() => playerRef.current?.isMuted() ??
   * Promise.resolve(false)`, delegating to the core RN bridge accessor
   * `LivebuyPlayerCoreRef.isMuted()` from `mute-preference-persist-across-session-
   * rn-core`). When provided, `attachPlayerTemplate` seeds the presentation
   * `muted` flag synchronously `false` (unchanged, regression-safe) and THEN,
   * once this Promise resolves, corrects it to the resolved value — reflecting
   * the wrapped native Player's app-session-persisted mute preference instead of
   * an unconditional `false`. A rejection is swallowed (kept at the synchronous
   * `false` seed, never thrown); a resolution arriving after `detach()` is
   * discarded (no stale write to an unmounted attachment). Omitted → attach
   * behaves exactly as before this change (no async branch at all).
   */
  queryIsMuted?: () => Promise<boolean>;
  /**
   * comment-moderation-entry-trigger-rn-template — 掛上 template 當下播放器「最近一次收到的標準化播放狀態」
   * （`playing` / `loading` / `startScreenPlaying` / `awaitingLive` …）。RN 的 template 可能晚於播放器開始播放才掛上
   * （`sdkConfig` 非同步解出、attachment 重建），錯過第一次 `playing` 通知；RN core 沒有同步讀取播放狀態的 API，
   * 所以由 host／容器在 attach 時帶入最近一次狀態。提供時，`attachPlayerTemplate` 在訂閱 `registerListener` 之後
   * 補送一次 `template.handlePlayerStateChange(initialPlayerState)`（與正常通知走同一入口、同一守門，不會重複彈）。
   * 省略 → 行為與先前完全相同。
   */
  initialPlayerState?: string;
  /** Test seam: provide a prebuilt template instead of constructing one. */
  template?: DefaultPlayerTemplate;
  /**
   * Test seam: provide a `registerListener` implementation. Defaults to the
   * core RN bridge `registerListener` from `livebuy-react-native`.
   */
  registerListener?: RegisterListener;
  /**
   * expose-player-moment-state-template — host seam to wire the player's typed
   * moment sources. momentState is NOT bridged to RN (intentional, parity with
   * the error `type` precedent which the host wires via the bridge `LBError`
   * event). The host receives the attachment and forwards the player's products
   * / header / subtitle / countdown / mute into the returned handle's
   * `handleMomentSnapshot` / `handleMutedChange` / `handleEndScreenCountdown` /
   * `handleAutoNextCancelled`. This optional callback is invoked once after the
   * handle is built so the host can register those forwarders in one place.
   */
  wireMoments?: (attachment: PlayerTemplateAttachment) => void;
}

/**
 * Handle returned from {@link attachPlayerTemplate} — the public, documented
 * per-Player accessor (expose-default-template-bindable-state §A). The host
 * obtains the Default template for the Player it just attached via
 * {@link template} and reads its host-bindable state (`feedItems` /
 * `unclaimedCount` / `unclaimedWinners` / `awardClaimResultState`).
 */
export interface PlayerTemplateAttachment {
  /**
   * The Default template wired to the unified event channel. READ surface
   * (feed items / unclaimed count + winners / award-claim result state) is the
   * public host contract; the host consumes state and never feeds events
   * directly. See {@link DefaultPlayerTemplate}.
   */
  readonly template: DefaultPlayerTemplate;
  /**
   * §B — register a coalesced "state changed" listener (no diff; re-read the
   * template's bindable state on each call). Returns an idempotent unsubscribe.
   * Convenience delegate of {@link DefaultPlayerTemplate.subscribe}; subscribe
   * either here or on `template` — both target the same emitter. Fired on the
   * JS thread, EXACTLY ONCE per single state change. Additive.
   */
  subscribe(listener: ChangeListener): Unsubscribe;
  /**
   * expose-player-moment-state-template — host-wired moment snapshot. momentState
   * is NOT on the unified channel (parity with the error `type` precedent), so
   * the host forwards the player's typed products / header / subtitle / start
   * availability here. A single snapshot fans into ONE coalesced notification.
   */
  handleMomentSnapshot(snapshot: {
    products?: readonly LBProduct[];
    activeProduct?: LBProduct | null;
    isSubscribed?: boolean;
    viewerCount?: number;
    subtitleAvailable?: boolean;
    subtitleEnabled?: boolean;
    hasStart?: boolean;
    next?: readonly EndScreenNavRow[];
    hot?: readonly EndScreenHotRow[];
  }): void;
  /** Host-wired player mute flag (no RN mute callback exists — host owns the ref). */
  handleMutedChange(muted: boolean): void;
  /** Host-wired auto-next countdown tick (momentState not bridged). */
  handleEndScreenCountdown(remain: number, active: boolean): void;
  /** Host-wired auto-next cancel — countdown→null, next/hot retained. */
  handleAutoNextCancelled(): void;
  /**
   * player-chrome-template — host-fed side-rail enabled flags (channel-derived:
   * chat / serviceLink / guestNameEdit, plus subtitleAvailable / hasStart). Fed
   * here because the channel is NOT on the unified channel (parity with the
   * notice-tab `injectNotices` host-fed precedent). Forwarded so the documented
   * host accessor can wire it (past review caught a forward being missed).
   */
  handleRailEnablement(flags: Partial<LBSideRailEnablement>): void;
  /**
   * rn-rail-enablement-channel-derive-template — host-fed channel-load-time
   * `chatEnabled`/`guestEditAvailable` derivation, fed from
   * `LBPlayerChannelInfo.liveStatus` / `.guestComment` (`onChannelChange`,
   * `rn-guest-comment-channel-bridge-core`). Internally calls
   * {@link deriveChatRailFlags} (the SAME formula the `POLL_RECEIVED` derivation
   * uses) then applies via the existing `handleRailEnablement` (per-field partial
   * merge — does NOT touch `subtitleAvailable` / `serviceLinkAvailable` /
   * `hasStart`).
   *
   * Fixes a false-negative gap: the native `PollManager` never starts for a
   * finished-live replay (`liveStatus != 1`), so `POLL_RECEIVED` never fires for
   * one — a video switch onto a replay left `chatEnabled`/`guestEditAvailable`
   * permanently zeroed by the preceding `VIDEO_SWITCH` → `template.clear()`, with
   * no later event able to correct it. RN has NO `ingestChannel()` (parity iOS/
   * Android channel-load-time derivation), so the host calls this on every
   * `onChannelChange` (parity with `handleHeaderChrome` / `handleNavTargets` —
   * host-fed, the host owns wiring it to the player's callback).
   */
  handleChannelRailInfo(fields: { liveStatus: number; guestComment: number }): void;
  /**
   * rn-live-announce-immediate-display-template — host-fed channel-load-time
   * `notice`/`sysNotice` (from `LBPlayerChannelInfo`, `rn-channel-notice-bridge-core`).
   * Forwards straight into the existing, unmodified
   * {@link DefaultPlayerTemplate.handleNoticeTexts} sink (idempotent
   * diff-then-notify — same one the `POLL_RECEIVED` "問題5" case already
   * calls).
   *
   * Fixes the same-shaped gap `live-announce-immediate-display-reference-ui-flutter`
   * fixed on Flutter first: the LIVE announce banner / notice tab previously
   * only appeared once the native `PollManager`'s first 5s round completed
   * (`PollManager` only starts once `.playing`), even though `channel.notice`/
   * `channel.sysNotice` are already known at the channel's first load. RN has
   * NO `ingestChannel()` (parity iOS/Android channel-load-time auto-feed —
   * iOS `DefaultPlayerTemplate.swift`'s `ingestChannel` calls
   * `handleChannelNotices` directly), so the host calls this on every
   * `onChannelChange` (parity with `handleChannelRailInfo`/`handleHeaderChrome`/
   * `handleNavTargets` — host-fed, the host owns wiring it to the player's
   * callback).
   *
   * Coexists with the existing `POLL_RECEIVED` → `handleNoticeTexts` path
   * (the LIVE mid-stream announce-update mechanism, left untouched) —
   * `handleNoticeTexts` itself is idempotent, so whichever path arrives first
   * wins and the other becomes a no-op once the values match; neither path
   * has priority over the other.
   */
  handleChannelNoticeInfo(fields: { notice: string; sysNotice: string }): void;
  /** player-chrome-template — host-wired bag-count (= `products.count`). */
  handleBagCount(count: number): void;
  /**
   * player-chrome-template — host-wired heart-burst beat. Normally driven by the
   * unified `VIDEO_LIKE` event automatically; this forwarder lets a host that
   * owns a typed `LIKE_PERFORMED` source drive the tick directly (D6).
   */
  handleLikePerformed(): void;
  /**
   * player-chrome-template — host-fed PlayerHeader top-bar chrome補欄 (`title` /
   * `hostName` / `shopLogo` / `shareUrl`) from the channel.
   */
  handleHeaderChrome(fields: {
    title?: string;
    hostName?: string;
    shopLogo?: string;
    shareUrl?: string;
    isLive?: boolean;
    // 回放（已結束直播）flag — host-fed (`type === 3 || (type === 2 && liveStatus === 3)`,
    // 用 exported `isFinishedLiveReplay(type, liveStatus)` 計算). parity iOS/Android.
    isFinishedLiveReplay?: boolean;
    // 限時搶購（flash sale）flag — host-fed passthrough of `channel.isFlashSale`
    // (channel-flash-sale-flag-template-rn). 純資料 passthrough，template 不做 UI 決策.
    isFlashSale?: boolean;
    // 直播管家搶購場 flag — host-fed passthrough of `channel.saleKeywordRequired`
    // (live-bid-rn-template). `true` + 商品 saleKeyword 空 → 明細 buyButtonHidden.
    saleKeywordRequired?: boolean;
  }): void;
  /**
   * swipe-navigate-rn-template — host-fed prev/next adjacent-video ids (resolved
   * from the public core channel: `channel.prev[0]?.id` / `channel.next[0]?.id`).
   * RN has no `ingestChannel()`, so the host forwards them here (parity with
   * `handleHeaderChrome`). Drives the read-only `template.navigationState`.
   */
  handleNavTargets(targets: { prevVideoId?: string | null; nextVideoId?: string | null }): void;
  /**
   * expose-other-goods-recommendations-template — host-fed「更多商品」候選清單
   * (`channel.otherGoods`). RN has NO `ingestChannel()`, so the host forwards it
   * here (parity with `handleHeaderChrome` / `handleNavTargets`). Cached only —
   * takes effect the next time a product-detail sheet opens
   * (`productDetailState.recommendations`).
   */
  handleOtherGoods(otherGoods: readonly LBProduct[] | undefined | null): void;
  /**
   * rn-add-to-cart-channel-shop-id-template — host-fed current channel shop id
   * (`LBPlayerChannelInfo.shopId`). RN has NO `ingestChannel()`, so the host forwards it
   * on every `onChannelChange` (parity with `handleHeaderChrome` / `handleOtherGoods`).
   * Overwritten by each call; `""` means "none". Cached only — the default add-to-cart
   * requester prefers it over `LivebuySDK.currentShopId()` (parity iOS / Android
   * `channel.shop.id`).
   */
  handleChannelShopId(shopId: string | undefined | null): void;
  /**
   * swipe-navigate-rn-template — switch to the previous adjacent video (delegates
   * to the injected `loadVideo`; no-op when there is no previous video / unwired).
   */
  navigateToPrev(): void;
  /**
   * swipe-navigate-rn-template — switch to the next adjacent video (delegates to
   * the injected `loadVideo`; no-op when there is no next video / unwired).
   */
  navigateToNext(): void;
  /**
   * VOD-2 — host-fed VOD playback progress (`position` / `duration` / `isPlaying`
   * / `isReplay`). `isReplay` (a LIVE stream scrubbed behind the live edge) drives
   * the reference-ui bottom-bar "聊天室已關閉" replay variant.
   */
  handlePlaybackProgress(fields: {
    position: number;
    duration: number;
    isPlaying: boolean;
    isReplay: boolean;
  }): void;
  /**
   * rn-vod-playback-progress-template — VOD play/pause control forwarder
   * (delegates to the injected `requestTogglePlayPause`; safe no-op when
   * unwired). No gating (play/pause is not a VOD-scrub concern).
   */
  togglePlayPause(): void;
  /**
   * rn-vod-playback-progress-template — VOD absolute-seek control forwarder
   * (delegates to the injected `requestSeek`; safe no-op when unwired). Pure
   * forwarder — the scrub gate (`vodScrubAllowed`) already lives client-side
   * in the RN core bridge, so this MUST NOT redo gating.
   */
  seek(seconds: number): void;
  /**
   * rn-vod-playback-progress-template — VOD relative-seek control forwarder
   * (delegates to the injected `requestSeekBy`; safe no-op when unwired). Same
   * no-regate contract as {@link PlayerTemplateAttachment.seek}.
   */
  seekBy(delta: number): void;
  /**
   * rn-vod-scrub-seek-tolerance-template — drag-to-scrub precision hint
   * forwarder (delegates to the injected `requestBeginScrub`; safe no-op
   * when unwired). MUST NOT trigger any seek or redo gating.
   */
  beginScrub(): void;
  /**
   * rn-vod-scrub-seek-tolerance-template — drag-to-scrub precision hint
   * forwarder (delegates to the injected `requestEndScrub`; safe no-op when
   * unwired). Same contract as {@link PlayerTemplateAttachment.beginScrub}.
   */
  endScrub(): void;
  /**
   * player-chrome-template — host-fed VideoInfoPanel info-tab fields (`title` /
   * `publishAt` / `shopName` / `shopIntro` / `shopLogo`; `description` EXCLUDED).
   */
  handleInfo(fields: {
    title?: string;
    publishAt?: string;
    shopName?: string;
    shopIntro?: string;
    shopLogo?: string;
  }): void;
  /**
   * player-chrome-template — host selects a VideoInfoPanel tab. `info` always
   * selectable; `notice` selectable only when the notice tab `canOpen` (no-op
   * otherwise, D4).
   */
  selectInfoTab(tab: LBInfoPanelTab): void;
  /**
   * product-sheet-stack-template — open the product-detail sheet for a tapped
   * product. The unified PRODUCT_CLICK params are LIGHT (`{ product_id, video_id,
   * diversion }`) — they do NOT carry the full `LBProduct` (specifications /
   * specOptions / stock). So, parity with the moment-state host-wired precedent,
   * the host resolves the full `LBProduct` (it has the products list) and forwards
   * it here with the diversion. `diversion==0` opens the in-app detail sheet;
   * `diversion==1` sets no detail state and routes the URL by `LBURLOpenPolicy`
   * (in-app browser for `livebuy.tv` + subdomains, system URL router for other
   * openable URLs, safe no-op otherwise — url-open-host-routing-template-rn).
   * Host-takeover (route A) excludes the detail sheet.
   */
  handleProductTap(product: { diversionUrl?: string } & Partial<LBProduct>, diversion: number): void;
  /** product-sheet-stack-template — host picks a variant chip. */
  selectVariant(groupIndex: number, optionIndex: number): void;
  /** product-sheet-stack-template — host sets the qty (clamped to [min, max]). */
  setQty(value: number): void;
  /** product-sheet-stack-template — host +1 (clamped to max). */
  incQty(): void;
  /** product-sheet-stack-template — host -1 (clamped to min). */
  decQty(): void;
  /**
   * product-sheet-stack-template — the add-to-cart intent (route B). Delegates to
   * the injected `addToCartRequester`; guards block an unselected variant / 缺貨 /
   * host-takeover. Forwarded here so the documented host accessor wires it (parity
   * with the other player-bound action forwards).
   */
  addToCart(): Promise<void>;
  /** product-sheet-stack-template — host dismisses the mini-cart peek. */
  dismissMiniCart(): void;
  /** product-sheet-stack-template — cart CTA「開啟購物車」passthrough. */
  openCart(): void;
  /**
   * product-sheet-stack-template — host-takeover toggle. When the host owns
   * add-to-cart (route A `CART_ADD_REQUEST`), set true so the template excludes
   * route B AND the detail sheet (avoid the double-write).
   */
  setHostOwnsCart(owns: boolean): void;
  /** live-bid-rn-template — 得標視窗「確定」：以全部 buyingId 呼叫確認 requester 一次後清空關閉。 */
  confirmBidWin(): void;
  /** live-bid-rn-template — 得標視窗「取消」：只清空關閉，不確認。 */
  dismissBidWon(): void;
  /**
   * 把一個原始 SDK 事件轉發進這個 attachment 的內部路由(與這個 attachment 自己經
   * core `registerListener` 收到事件時的處理**完全等價**——底層都是同一個
   * `routeEvent(template, event)`)。
   *
   * 用途:當這個 attachment 自己的 core 單槽註冊被另一個呼叫端(典型情境:稍後掛載的
   * reference-ui drop-in 容器)取代、不再收到任何事件時,讓「目前實際持有 core 單槽」的那個
   * 呼叫端把它收到的事件轉發進來,讓這份 template 的內部狀態機(`startScreen.phase` 等)繼續推進。
   *
   * 呼叫端契約(呼叫端自行負責,本方法不做防重放):同一個 `LBSdkEvent` 對同一個 attachment
   * MUST 恰好送達一次——要嘛經這個 attachment 自己的 core 註冊、要嘛經這裡轉發,兩者 MUST NOT
   * 同時發生於同一個事件(部分路由分支非冪等,如 `VIDEO_SWITCH` → `template.clear()`,重放
   * 會造成非預期的狀態重置)。
   */
  handleEvent(event: LBSdkEvent): void;
  /** Detach the unified listener. Call on host unmount. Idempotent. */
  detach(): void;
}

/**
 * Route one unified SDK event to the Default Player template (parity with the
 * iOS `TemplateAuxListener.onEventTriggered` + route-A callback fan-out).
 */
function routeEvent(template: DefaultPlayerTemplate, event: LBSdkEvent): void {
  const params = (event.params ?? {}) as Record<string, unknown>;
  switch (event.eventName) {
    case ROUTED.PRODUCT_CLICK: {
      // The unified PRODUCT_CLICK params are light ({product_id, video_id}); the
      // diversion URL is not carried on this channel, so handleProductTap
      // degrades to a safe no-op unless a diversionUrl is present. diversion is
      // read from params when the bridge surfaces it (defaults to 0).
      const diversion = typeof params.diversion === 'number' ? params.diversion : 0;
      template.handleProductTap(params as { diversionUrl?: string }, diversion);
      break;
    }
    case ROUTED.POLL_RECEIVED: {
      template.handlePollReceived(params);
      // 問題4 — the native core relays the CURRENT channel `guest_comment` + `live_status` on every
      // POLL_RECEIVED (the live channel-settings refresh updates them mid-live). Re-derive
      // `chatEnabled` (`live_status === 1 && guest_comment === 1`) so a backend「開啟訪客留言」change
      // enables the guest's chat WITHOUT a re-enter. Guarded on presence so an older native (no
      // field) never clobbers the rail. Idempotent (diff-then-notify in the template).
      //
      // guest-edit-available-poll-derive-template-rn — the SAME `guest_comment` value also drives
      // `guestEditAvailable` (Guest-rename allowed). Its formula is DELIBERATELY narrower than
      // `chatEnabled`'s (`guest_comment === 1` only, no `live_status` gate) — mirrors iOS
      // `DefaultPlayerTemplate.ingestChannel`'s formula for this flag. Reuses the SAME presence guard
      // (single data source) and folds into the SAME `handleRailEnablement` call (per-field partial
      // merge — does not clobber `subtitleAvailable` / `serviceLinkAvailable` / `hasStart`).
      if (params.guest_comment !== undefined) {
        const { chatEnabled, guestEditAvailable } = deriveChatRailFlags(
          Number(params.live_status),
          Number(params.guest_comment),
        );
        template.handleRailEnablement({ chatEnabled, guestEditAvailable });
      }
      // 問題5 — the native core relays the CURRENT channel `notice` / `sys_notice` on every
      // POLL_RECEIVED (live-notice-poll-relay-core). Ingest it so the LIVE 公告 banner / notice tab
      // show on initial load AND update mid-live when 後台 changes the 公告 — RN has NO native
      // `onChannelRefresh` consumer (iOS / Android natives ingest via that callback). OUTSIDE the
      // backlog gate (公告 is current channel state, NOT feed content — apply every round). Guarded on
      // presence so an older native (no field) never clobbers an existing 公告. `handleNoticeTexts` is
      // idempotent (diff-then-notify; empties collapse the notice tab's `canOpen`).
      if (params.notice !== undefined || params.sys_notice !== undefined) {
        const sysNotice = typeof params.sys_notice === 'string' ? params.sys_notice : '';
        const notice = typeof params.notice === 'string' ? params.notice : '';
        template.handleNoticeTexts(sysNotice, notice);
      }
      // backlog gate（chat-history-dedupe）：以 native 的 `is_backlog` cursor 訊號 + per-session 旗標
      // 分流 feed ingestion——後續輪真實新訊息（含後台刻意重送）一律灌、首輪 backlog 首次灌當歷史首屏、
      // 已 ingest 過的 backlog 重放整批 skip（換片漏 clear / 重入疊加）。判定只看 cursor 訊號 + 旗標，
      // NOT 內容（內容去重會誤殺後台刻意重送的真實通知）。handlePollReceived / handleRailEnablement /
      // handleLiveEnd 為冪等，維持每輪呼叫（不受 gate 影響）。
      if (template.shouldIngestPoll(params.is_backlog === true)) {
      // §1 — derive activity (join / purchase) + chat (push / comments) + live-
      // end from the full payload (NOT separate events; parity with native
      // onPollReceived). user[] → showJoin (Join tier), rush[] → showPurchase
      // (Purchase tier). The tier markers feed the merged feed model.
      forEachText(params.user, (t) => template.handleActivityNotice(t, ActivityTier.Join));
      forEachText(params.rush, (t) => template.handleActivityNotice(t, ActivityTier.Purchase));
      // push[] → handlePush: event-begin pushes (eid>0 && (ek非空 || at==='begin'))
      // surface as event-join items; everything else stays a chat row. comments[]
      // have no event metadata → always chat. The host's ChatView source is
      // untouched (data-layer merge only — single merge point).
      if (Array.isArray(params.push)) {
        for (const row of params.push) {
          const r = row as {
            eid?: unknown;
            ek?: unknown;
            at?: unknown;
            color?: unknown;
            ct?: unknown;
            p?: unknown;
            price?: unknown;
            kind?: unknown;
            id?: unknown;
            author?: unknown;
          };
          // chat-composed-text-rn-template — text / name / reply 改讀原生 core 組好的 composed_*，缺 / 非字串
          // 時退回 text / name / reply（composedOr）。判型（kind / color / eid / ek / at / ct / p）仍看原始欄位。
          const text = composedOr(row, 'text');
          if (typeof text === 'string') {
            // color / ct / p are forwarded so handlePush can route SYSTEM / 商品推播 notices
            // (product-push color #66F796 / event / promo) through the de-duped path
            // (activity-feed-dedupe-system-push parity). `name` is the author nickname
            // (chat-nickname-display) — only ordinary user chat keeps it (system notices ignore it).
            // chat-message-taxonomy ⑤ — `kind` 判型 wire 字串（停止 color 反推）、`reply` 被回覆
            // 引用內容（主播 / AI 回覆的引用框）。核心 pollReceivedEventParams 已序列化（缺則退回 color）。
            // rn-chat-push-id-dedupe-template — `id`（既有 wire 欄位，早已透傳、先前從未被讀取）供
            // `handlePush` 以身分去重擋掉後端相鄰兩輪 poll 之間重送同一筆 push 造成的重複顯示。
            template.handlePush(text, {
              eid: typeof r.eid === 'number' ? r.eid : undefined,
              ek: typeof r.ek === 'string' ? r.ek : undefined,
              at: typeof r.at === 'string' ? r.at : undefined,
              color: typeof r.color === 'string' ? r.color : undefined,
              ct: typeof r.ct === 'string' ? r.ct : undefined,
              p: typeof r.p === 'string' ? r.p : undefined,
              // chat-message-taxonomy ⑤ — 已格式化開賣價（onsale 商品開賣卡現價，核心序列化提供）。
              price: typeof r.price === 'string' ? r.price : undefined,
              name: composedOr(row, 'name'),
              kind: typeof r.kind === 'string' ? r.kind : undefined,
              reply: composedOr(row, 'reply'),
              id: typeof r.id === 'string' ? r.id : undefined,
              // sdk-comment-moderation-rn-template — 作者鍵（核心 pollReceivedEventParams 透傳；缺 → undefined）。
              author: typeof r.author === 'string' ? r.author : undefined,
            });
          }
        }
      }
      forEachText(params.comments, (t) => template.handleChatMessage(t));
      } // end backlog gate
      if (params.live_end === 1) template.handleLiveEnd();
      break;
    }
    case ROUTED.SDK_CONFIG_REFRESHED:
      // sdk-comment-moderation-rn-template — config 背景刷新 / `refreshConfig()` 成功：更新 moderation 入口旗標。
      // 通知型事件，host 自己的 listener 照常收到。
      template.handleSdkConfigRefreshed(params);
      break;
    case ROUTED.VIDEO_COMMENT:
      // comment-moderation-own-comment-rn-template — 通知型事件（原生在送出成功、作者鍵已記錄後 dispatch）；
      // host 自己的 listener 照常收到。
      template.handleVideoComment();
      break;
    case ROUTED.VIDEO_STATE_CHANGE: {
      const state = typeof params.state === 'string' ? params.state : '';
      template.handlePlayerStateChange(state);
      break;
    }
    case ROUTED.DISMISS_REQUEST:
      template.handleDismissRequest();
      break;
    case ROUTED.WIN_RECEIVED: {
      const { winner, text } = decodeWinner(params);
      template.handleWinReceived(winner, text);
      break;
    }
    case ROUTED.AWARD_CLAIM_RESULT:
      // §4 — result-state mapping; claimed removes the in-flight winner.id from
      // the unclaimed set (the template tracks the last submitted winner).
      //
      // DELIBERATELY passes NO second argument: this router does NOT read a winner id
      // out of the wire params — the template's `lastSubmittedWinnerId` is the single
      // source (parity iOS). Re-verified under win-claim-email-submit-rn-template:
      // Android hit a key drift here (`AwardClaimResultMapper.claimedWinnerId` read
      // `params["id"]` while the wire key is `winner_id`; `id` belongs to
      // WIN_RECEIVED). RN cannot hit it because it never touches that key — do NOT
      // "helpfully" start reading one without checking `LBAwardClaimResultParams`.
      template.handleAwardClaimResult({
        status: typeof params.status === 'string' ? params.status : '',
        award_type: typeof params.award_type === 'string' ? params.award_type : '',
        event_id: typeof params.event_id === 'number' ? params.event_id : null,
        award_code: typeof params.award_code === 'string' ? params.award_code : null,
      });
      break;
    case ROUTED.AUTH_REQUIRED:
      // auth-gate-template-state — map an un-intercepted「需登入」into the
      // auth-gate state. The unified `registerListener` channel is
      // OBSERVATION-only (LBSdkEvent carries NO interception-result flag, the
      // handler returns void), so `hostIntercepted` is UNCONDITIONALLY false
      // here — the host's primary-listener takeover return is resolved natively
      // and never surfaced back to JS (parity with the RN award-claim /
      // event-join host-takeover-by-convention precedent; the exclusion path is
      // exercised at the model level, see AuthGate). This router CANNOT change
      // core interception / PendingAuthStore / auto-PiP.
      template.handleAuthRequired(params, /* hostIntercepted */ false);
      break;
    case ROUTED.AUTH_STATE_CHANGED:
      // auth-gate-template-state — notification event; the router does not
      // return (registerListener handlers return void). Reads snake_case
      // `state` / `display_name`; `resumed_action` is NOT read into state.
      template.handleAuthStateChanged(params);
      break;
    case ROUTED.AWAIT_GOODS_CHANGED:
      // await-toggle-and-notice-tab-template-state — authoritative await-flag
      // correction. Notification event; reads snake_case `goods_gpn` / `enabled`
      // and corrects ONLY the await flag (notice untouched — non-mutual-exclusion).
      template.handleAwaitGoodsChanged(params);
      break;
    case ROUTED.NOTICE_GOODS_CHANGED:
      // await-toggle-and-notice-tab-template-state — authoritative notice-flag
      // correction. Corrects ONLY the notice flag (await untouched).
      template.handleNoticeGoodsChanged(params);
      break;
    case ROUTED.VIDEO_LIKE:
      // player-chrome-template — a real like success → bump the heart-burst tick.
      // Wire key is snake_case `{ video_id }` (design D6 / R5); the tick itself
      // carries no payload (the like count is intentionally NOT exposed, OQ2).
      template.handleLikePerformed();
      break;
    case ROUTED.VIDEO_SWITCH:
      // activity-feed-clear-on-video-switch parity — core dispatched a real video
      // change (only fired when prev != new id; first-load / same-video retry never
      // reach here). Reset the per-video-session state (merged feed + unclaimed win
      // entry + …) so the next video starts clean. `clear()` is the shared reset.
      template.clear();
      break;
    case ROUTED.VIDEO_OPEN:
      // restriction-gate-template parity — channel-apply carries the SOFT display-gate
      // `is_restriction` (additive param, Int 0/1). Derive `isRestricted` (=== 1; non-1
      // / missing → false fail-open) so reference-ui overlays the upgrade mask. RN has
      // NO ingestChannel, so VIDEO_OPEN is the channel feed; diff-then-notify lives in
      // the template. core does NOT block playback (soft gate).
      template.applyRestriction(params.is_restriction === 1);
      // cart-add-tier2-unify — VIDEO_OPEN carries `video_id`; track it as the template's
      // currentVideoId so addToCart threads it into CART_ADD_REQUEST.video_id (RN has no
      // ingestChannel). pure assignment (no notify / no pixel impact).
      template.setCurrentVideoId(
        typeof params.video_id === 'string' ? params.video_id : null,
      );
      // swipe-nav-video-open-wiring — VIDEO_OPEN additively carries
      // `prev_video_id`/`next_video_id` (video-open-prev-next-bridge-core; key
      // omitted, not null, when there is no adjacent video in that direction).
      // RN has no ingestChannel, so this is the sole feed for the adjacent-video
      // swipe-navigate targets; tolerant cast matches `video_id` above (non-string
      // / missing → null). Purely additive: does not change handleNavTargets /
      // DefaultPlayerNavigation, just adds this call site as one more caller.
      template.handleNavTargets({
        prevVideoId: typeof params.prev_video_id === 'string' ? params.prev_video_id : null,
        nextVideoId: typeof params.next_video_id === 'string' ? params.next_video_id : null,
      });
      break;
    case ROUTED.CHAT_HISTORY_LOADED:
      // fix-rn-replay-chat-progressive-reveal-template — DELIBERATE no-op. This case
      // used to call `handleReplayChatRevealed`, but `CHAT_HISTORY_LOADED` is a native
      // ONE-SHOT event (fires once, when all comment pages are fetched, carrying the
      // FULL video's comments) — not the PROGRESSIVE per-tick reveal
      // `handleReplayChatRevealed`'s reconcile logic assumes (an ever-growing prefix as
      // playback advances). Routing the one-shot full list into it made the first call
      // always append EVERYTHING at once (appendedCount starts at 0, so
      // incomingCount >= appendedCount unconditionally) — the reported bug ("replay chat
      // shows all messages instantly instead of over time"). iOS/Android never routed
      // this event here either (they only ever consumed the native PROGRESSIVE
      // `onReplayChatRevealed` typed callback, which the RN native bridge does not yet
      // forward — a separate core-layer follow-up). `handleReplayChatRevealed` itself is
      // left in place, ready for a future correct caller once that bridge exists.
      break;
    case ROUTED.BID_WON:
      // live-bid-rn-template — BID_WON（ordered 或 failed）→「恭喜搶購成功」視窗狀態。通知型事件：
      // routeEvent 只觀察（registerListener handler 回傳 void、無攔截結果），host 自己的 listener 照常
      // 收到同一個事件（parity iOS / Android aux listener `return false`）。
      template.handleBidWon(params);
      break;
    case ROUTED.BID_PLACE_RESULT:
      // keyword-bid-result-toast-rn-template — 聊天「關鍵字+數量」下標由原生 core 在背景送出，只有這個事件帶回
      // 結果；按鈕下標的事件在 handleBidPlaceResult 內忽略。通知型事件，host listener 照常收到。
      template.handleBidPlaceResult(params);
      break;
    default:
      // Every other event is the host's own listener's responsibility; the
      // template never double-processes them.
      break;
  }
}

/**
 * Attach a Default Player template to the unified bridge event channel.
 *
 * Call when the host mounts the player component. The returned handle's
 * `detach()` unsubscribes the unified listener — call it on unmount.
 */
export function attachPlayerTemplate(
  options: AttachPlayerTemplateOptions,
): PlayerTemplateAttachment {
  const template =
    options.template ??
    new DefaultPlayerTemplate({
      sdkConfig: options.sdkConfig,
      hostOptions: options.hostOptions ?? LivebuyUI.hostOptions,
      onDismiss: options.onDismiss,
      requestAwardClaim: options.requestAwardClaim,
      requestEventJoin: options.requestEventJoin,
      requestGuestNameEdit: options.requestGuestNameEdit,
      setAwaitGoods: options.setAwaitGoods,
      setNoticeGoods: options.setNoticeGoods,
      addToCartRequester: options.addToCartRequester,
      isLoggedInProvider: options.isLoggedInProvider,
      requireLoginForAddToCartProvider: options.requireLoginForAddToCartProvider,
      registerPendingRetryProvider: options.registerPendingRetryProvider,
      dispatchAuthRequiredProvider: options.dispatchAuthRequiredProvider,
      hostOwnsCart: options.hostOwnsCart,
      bidRequester: options.bidRequester,
      bidConfirmRequester: options.bidConfirmRequester,
      moderationService: options.moderationService,
      moderationTermsStore: options.moderationTermsStore,
      moderationConfigProvider: options.moderationConfigProvider,
      isOwnAuthor: options.isOwnAuthor,
      ownAuthorProbe: options.ownAuthorProbe,
      moderationTermsModeProvider: options.moderationTermsModeProvider,
      onOpenCart: options.onOpenCart,
      loadVideo: options.loadVideo,
      requestTogglePlayPause: options.requestTogglePlayPause,
      requestSeek: options.requestSeek,
      requestSeekBy: options.requestSeekBy,
      requestBeginScrub: options.requestBeginScrub,
      requestEndScrub: options.requestEndScrub,
    });

  // Declared here (moved up from its previous spot just before `attachment` is
  // built) so the async mute-correction `.then` closure below can reference it —
  // the guard it reads only flips to `true` once `detach()` is actually called;
  // see `PlayerTemplateAttachment.detach()` further down for the idempotent flip.
  let detached = false;

  // player-default-unmuted-template — seed the presentation mute flag = false
  // (unmuted / sound on by default), matching the core engines' default-unmuted main
  // playback (player-default-unmuted-core). momentState carries no `muted`; the host
  // (which owns the player ref + native setMuted) forwards subsequent flips via
  // `handleMutedChange`. Parity iOS TemplateAttachment.swift `template.handleMuted(false)`.
  // No-op for a freshly-built template given the new false default, but kept as the
  // explicit "attach = re-seed unmuted" contract so a reused `options.template`
  // (possibly left muted) is re-seeded unmuted on attach. This synchronous seed
  // runs UNCONDITIONALLY (regression-safe: identical to pre-`queryIsMuted` behavior).
  template.handleMutedChange(false);

  // mute-preference-persist-across-session-rn-template — when the host wires
  // `queryIsMuted` (a Promise-returning read of the wrapped native Player's ACTUAL
  // current mute state, parity iOS `vc.isMuted` / Android `MutePreferenceStore
  // .current()`), asynchronously correct the synchronous `false` seed above once it
  // resolves. This can't be done synchronously like iOS/Android — RN template holds
  // no player ref, and the RN bridge accessor behind `queryIsMuted` is inherently a
  // Promise (`LivebuyPlayerCoreRef.isMuted()`, `mute-preference-persist-across-
  // session-rn-core`). `handleMutedChange` is idempotent diff-then-notify, so a
  // resolution matching the `false` seed is a harmless no-op; only a resolution of
  // `true` (an inherited app-session mute preference) produces an observable change.
  // Any rejection is swallowed (defensive — `queryIsMuted` is an arbitrary
  // host-supplied function, `isMuted()` itself is documented to never reject) and
  // NEVER thrown from here; a resolution arriving after `detach()` is discarded (no
  // write to an attachment the host has already torn down).
  if (options.queryIsMuted) {
    options.queryIsMuted().then(
      (muted) => {
        if (!detached) template.handleMutedChange(muted);
      },
      () => {
        // Swallow: keep the existing `false` seed, never throw / unhandled-reject.
      },
    );
  }

  const subscribe = options.registerListener ?? defaultRegisterListener;
  const unsubscribe = subscribe((event) => routeEvent(template, event));
  // 補送掛上之前已發生的播放狀態（見 `initialPlayerState`）；晚於 `playing` 才掛上時，提前條款仍能在此判定。
  if (options.initialPlayerState !== undefined) template.handlePlayerStateChange(options.initialPlayerState);

  const attachment: PlayerTemplateAttachment = {
    template,
    subscribe(listener: ChangeListener): Unsubscribe {
      // §B — delegate to the template's emitter so both handles share one
      // subscription set (no duplicate dispatch).
      return template.subscribe(listener);
    },
    // expose-player-moment-state-template — host-wired moment forwarders.
    // momentState is NOT bridged; the host calls these (error `type` precedent).
    handleMomentSnapshot(snapshot): void {
      template.handleMomentSnapshot(snapshot);
    },
    handleMutedChange(muted: boolean): void {
      template.handleMutedChange(muted);
    },
    handleEndScreenCountdown(remain: number, active: boolean): void {
      template.handleEndScreenCountdown(remain, active);
    },
    handleAutoNextCancelled(): void {
      template.handleAutoNextCancelled();
    },
    // player-chrome-template — host-fed / host-wired chrome forwarders. Channel /
    // moment data is NOT on the unified channel (parity with notice-tab), so the
    // host forwards it here. Heart-burst is auto-driven from VIDEO_LIKE; this
    // forwarder lets a typed-source host drive it directly.
    handleRailEnablement(flags): void {
      template.handleRailEnablement(flags);
    },
    // rn-rail-enablement-channel-derive-template — channel-load-time derivation
    // (parity with the POLL_RECEIVED case's deriveChatRailFlags call; fixes the
    // finished-live-replay false-negative gap described on the interface JSDoc).
    handleChannelRailInfo(fields): void {
      const { chatEnabled, guestEditAvailable } = deriveChatRailFlags(
        fields.liveStatus,
        fields.guestComment,
      );
      template.handleRailEnablement({ chatEnabled, guestEditAvailable });
    },
    // rn-live-announce-immediate-display-template — channel-load-time forwarder,
    // straight pass-through into the existing `handleNoticeTexts` sink (no
    // derivation; parameter order matches the `POLL_RECEIVED` case — sysNotice
    // first).
    handleChannelNoticeInfo(fields): void {
      template.handleNoticeTexts(fields.sysNotice, fields.notice);
    },
    handleBagCount(count: number): void {
      template.handleBagCount(count);
    },
    handleLikePerformed(): void {
      template.handleLikePerformed();
    },
    handleHeaderChrome(fields): void {
      template.handleHeaderChrome(fields);
    },
    // swipe-navigate-rn-template — host-fed prev/next adjacent-video ids + the two
    // navigate forwarders (delegate to the injected `loadVideo`). Channel data is
    // NOT on the unified channel (parity with `handleHeaderChrome`), so the host
    // forwards the resolved ids here.
    handleNavTargets(targets): void {
      template.handleNavTargets(targets);
    },
    handleOtherGoods(otherGoods): void {
      template.handleOtherGoods(otherGoods);
    },
    handleChannelShopId(shopId): void {
      template.handleChannelShopId(shopId);
    },
    navigateToPrev(): void {
      template.navigateToPrev();
    },
    navigateToNext(): void {
      template.navigateToNext();
    },
    handlePlaybackProgress(fields): void {
      template.handlePlaybackProgress(fields);
    },
    togglePlayPause(): void {
      template.togglePlayPause();
    },
    seek(seconds: number): void {
      template.seek(seconds);
    },
    seekBy(delta: number): void {
      template.seekBy(delta);
    },
    beginScrub(): void {
      template.beginScrub();
    },
    endScrub(): void {
      template.endScrub();
    },
    handleInfo(fields): void {
      template.handleInfo(fields);
    },
    selectInfoTab(tab: LBInfoPanelTab): void {
      template.selectInfoTab(tab);
    },
    // product-sheet-stack-template — sheet-stack intent forwarders. The unified
    // PRODUCT_CLICK is light (no full LBProduct), so the host forwards the full
    // product + diversion here (moment-state host-wired precedent); the add /
    // variant / qty / mini-cart / cart intents forward to the template.
    handleProductTap(product, diversion: number): void {
      template.handleProductTap(product, diversion);
    },
    selectVariant(groupIndex: number, optionIndex: number): void {
      template.selectVariant(groupIndex, optionIndex);
    },
    setQty(value: number): void {
      template.setQty(value);
    },
    incQty(): void {
      template.incQty();
    },
    decQty(): void {
      template.decQty();
    },
    addToCart(): Promise<void> {
      return template.addToCart();
    },
    dismissMiniCart(): void {
      template.dismissMiniCart();
    },
    openCart(): void {
      template.openCart();
    },
    setHostOwnsCart(owns: boolean): void {
      template.setHostOwnsCart(owns);
    },
    confirmBidWin(): void {
      template.confirmBidWin();
    },
    dismissBidWon(): void {
      template.dismissBidWon();
    },
    handleEvent(event: LBSdkEvent): void {
      routeEvent(template, event);
    },
    detach(): void {
      if (detached) return;
      detached = true;
      unsubscribe();
    },
  };
  // Let the host wire the player's typed moment sources in one place (D8).
  options.wireMoments?.(attachment);
  return attachment;
}

// MARK: - widget-content-template — Widget attach + host accessor (D7)
//
// Symmetric with `attachPlayerTemplate`. On iOS / Android the widget template
// binds the core `LivebuyWidget` instance directly (it reads `videos` / mode /
// pagination / liveVideo / isClosed and reacts to the widget's callbacks). On RN
// the JS template layer cannot hold the native widget, so — parity with the
// moment-state host-wired precedent — the HOST forwards the widget's typed
// content into the returned handle's `handleWidgetSnapshot` / `handleWidgetClose`
// and the bridge `LBWidgetResponse` root settings
// (`onWidgetResponse(LBWidgetSettings)` — colors bridged by
// `widget-bridge-color-core`, `productCard` by `widget-product-card-bridge-rn`)
// into `handleWidgetColors`. The accessor
// returns `undefined` when the template is not installed or the widget is not
// attached (NEVER throws), per the spec's "未安裝/未 attach 回空" contract.

/** Optional injection seam so unit tests can drive a fake widget template. */
export interface AttachWidgetTemplateOptions {
  sdkConfig: SDKConfig;
  hostOptions?: LBUIOptions | null;
  /** EXISTING card-tap → open Player passthrough (UNCHANGED). */
  onVideoTap?: (videoId: string) => void;
  /** Test seam: provide a prebuilt template instead of constructing one. */
  template?: DefaultWidgetTemplate;
  /**
   * widget-content-template — host seam to wire the widget's typed content
   * source. The widget content (videos / pagination / mode / isClosed) is NOT on
   * a unified channel on RN (design D7), so the host forwards the core widget's
   * snapshot + colors into the returned handle. This optional callback is invoked
   * once after the handle is built so the host registers those forwarders in one
   * place (parity with `attachPlayerTemplate`'s `wireMoments`).
   */
  wireWidget?: (attachment: WidgetTemplateAttachment) => void;
}

/**
 * Handle returned from {@link attachWidgetTemplate} — the public, documented
 * per-Widget accessor (widget-content-template, symmetric with
 * {@link PlayerTemplateAttachment}). The host obtains the Default widget template
 * for the Widget it just attached via {@link template} and reads its
 * host-bindable widget-content view-model ({@link DefaultWidgetTemplate.content}).
 */
export interface WidgetTemplateAttachment {
  /**
   * The Default widget template. READ surface ({@link
   * DefaultWidgetTemplate.content} + the EXISTING layout keys / `handleVideoTap`)
   * is the public host contract; the host consumes state and never feeds the
   * widget content directly (it uses the forwarders below).
   */
  readonly template: DefaultWidgetTemplate;
  /**
   * §B — register a coalesced "state changed" listener (no diff; re-read
   * {@link DefaultWidgetTemplate.content} on each call). Returns an idempotent
   * unsubscribe. Convenience delegate of {@link DefaultWidgetTemplate.subscribe};
   * subscribe either here or on `template` — both target the same emitter. Fired
   * on the JS thread, EXACTLY ONCE per single state change. Additive.
   */
  subscribe(listener: ChangeListener): Unsubscribe;
  /**
   * widget-content-template — host-forwarded core-widget snapshot (videos / mode
   * / pagination / liveVideo / isClosed). The widget content is host-wired on RN
   * (design D7), so the host forwards the core widget's typed content here. A
   * single snapshot fans into ONE coalesced notification.
   */
  handleWidgetSnapshot(snapshot: LBWidgetSnapshot): void;
  /**
   * widget-content-template / widget-product-card-content-template —
   * host-forwarded `/sdk/widget` response-root settings (the bridge
   * `LivebuyWidgetCore.onWidgetResponse(LBWidgetSettings)` callback: the
   * `widget-bridge-color-core` colors plus the `widget-product-card-bridge-rn`
   * `productCard`). RAW PASSTHROUGH — the template MUST NOT interpret. Missing
   * colors keep the core defaults (`widgetColor = 1` / `widgetBgcolor = null`);
   * a missing `productCard` is `null` and is NEVER defaulted to `'inside'`.
   *
   * Accepts `LBWidgetColors` widened with an OPTIONAL `productCard`, so both the
   * bridge's `LBWidgetSettings` and an existing colors-only call are legal.
   */
  handleWidgetColors(settings: LBWidgetSettingsInput): void;
  /**
   * widget-content-template — host-forwarded floating-widget close (the core
   * `LivebuyWidgetRef.simulateClose()` / `LivebuyFloatingWidgetRef.simulateClose()`
   * exit) → derives `mode == minimized` (D3).
   */
  handleWidgetClose(): void;
  /** Detach the widget accessor. Call on host unmount. Idempotent. */
  detach(): void;
}

/**
 * Live registry of attached widget templates so the static {@link
 * widgetTemplate} accessor can resolve "未安裝/未 attach 回空" (spec). Keyed by
 * the host-supplied widget key (RN has no native widget handle in JS; the host
 * passes a stable key — e.g. the `shopId` — symmetric with iOS keying by the
 * `LivebuyWidget` instance). An entry is removed on `detach()`.
 */
const attachedWidgets = new Map<string, WidgetTemplateAttachment>();

/**
 * Attach a Default widget template (widget-content-template). Returns the public
 * accessor handle; the host forwards the core widget's typed content + colors
 * into it (RN host-wired, design D7). `widgetKey` (e.g. the `shopId`) lets the
 * static {@link widgetTemplate} accessor resolve the instance later; pass the
 * same key the host uses for the `LivebuyWidget`. Call `detach()` on unmount.
 */
export function attachWidgetTemplate(
  options: AttachWidgetTemplateOptions & { widgetKey?: string },
): WidgetTemplateAttachment {
  const template =
    options.template ??
    new DefaultWidgetTemplate({
      sdkConfig: options.sdkConfig,
      hostOptions: options.hostOptions ?? LivebuyUI.hostOptions,
      onVideoTap: options.onVideoTap,
    });

  let detached = false;
  const attachment: WidgetTemplateAttachment = {
    template,
    subscribe(listener: ChangeListener): Unsubscribe {
      // §B — delegate to the template's emitter so both handles share one
      // subscription set (no duplicate dispatch).
      return template.subscribe(listener);
    },
    handleWidgetSnapshot(snapshot: LBWidgetSnapshot): void {
      template.handleWidgetSnapshot(snapshot);
    },
    handleWidgetColors(settings: LBWidgetSettingsInput): void {
      template.handleWidgetColors(settings);
    },
    handleWidgetClose(): void {
      template.handleWidgetClose();
    },
    detach(): void {
      if (detached) return;
      detached = true;
      if (options.widgetKey != null) attachedWidgets.delete(options.widgetKey);
    },
  };
  if (options.widgetKey != null) attachedWidgets.set(options.widgetKey, attachment);
  // Let the host wire the widget's typed content source in one place (D7).
  options.wireWidget?.(attachment);
  return attachment;
}

/**
 * Public accessor (symmetric with the iOS `LivebuyUI.widgetTemplate(for:)`):
 * given a widget key (the same key the host passed to {@link
 * attachWidgetTemplate}, e.g. the `shopId`), return its attached Default widget
 * template — or `undefined` when the template is not installed or that widget is
 * not attached. NEVER throws (spec "未安裝/未 attach 回空、不丟例外").
 */
export function widgetTemplate(widgetKey: string): DefaultWidgetTemplate | undefined {
  if (!LivebuyUI.isInstalled) return undefined;
  return attachedWidgets.get(widgetKey)?.template;
}
