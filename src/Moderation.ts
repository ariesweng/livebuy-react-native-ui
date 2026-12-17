import type {
  LBBlockResult,
  LBBlockedUser,
  LBModerationConfig,
  LBModerationReportReason,
  LBModerationTermsMode,
} from 'livebuy-react-native';
import type { ChatFeedItem, FeedItem } from './ActivityFeed';

// MARK: - 留言檢舉與封鎖（view-model 層，sdk-comment-moderation-rn-template，parity iOS
// `DefaultModeration.swift` / Android `DefaultModeration.kt`）
//
// Zero-pixel view-model（App Store Guideline 1.2）。承載 D12 設計稿的長按選單 / 檢舉理由 / 條款同意 /
// 封鎖名單四個畫面的**狀態與動作**；文案與像素屬 reference-ui。core（`LivebuySDK.reportComment` 等）不攔端點，
// 入口是否出現只在這一層（`isModerationEnabled`）。
//
// 影子模式：被商家封鎖 / 隱藏的作者本人仍看得到自己的留言，`removed` 不會通知他——本檔 **MUST NOT**
// 提供任何「你被封鎖」狀態、outcome 或旗標。
//
// 沒有 React、沒有 react-native View：純 TS。對 core 的呼叫經 {@link ModerationService} 注入（預設 lazy-require
// 真實 `LivebuySDK`，同 DefaultTemplate 其他預設 requester）。

// MARK: - Public value types

/** 被選中的留言（長按選單的對象）。 */
export interface LBModerationTarget {
  readonly commentId: string;
  /** 作者鍵（可能缺：自動留言 / 舊後端）。 */
  readonly author?: string;
  /** 作者暱稱（供 `blocked` outcome 用）。 */
  readonly name?: string;
  readonly text: string;
}

/**
 * 條款同意通過後要接續的動作。`enterChat` = 進入主播放時的提前條款（comment-moderation-adjustments-rn-template 引入、
 * comment-moderation-entry-trigger-rn-template 改為進場觸發；值保留原名，語意為「進場」），沒有待續動作（同意後回 `idle`）。
 */
export type LBModerationPendingAction = 'report' | 'block' | 'enterChat';

/** 封鎖名單畫面狀態。 */
export type LBBlockListState =
  | { readonly type: 'loading' }
  | { readonly type: 'empty' }
  | { readonly type: 'items'; readonly items: readonly LBBlockedUser[] }
  | { readonly type: 'failed' };

/**
 * 檢舉 / 封鎖流程狀態機（`idle → chatAction → [termsConsent] → reportReason → submitting → idle`；
 * `chatAction → [termsConsent] → submitting(block) → idle`；提前條款 `idle → termsConsent(enterChat) → idle`；
 * `blockList(...)`）。
 */
export type LBModerationState =
  | { readonly type: 'idle' }
  | { readonly type: 'chatAction'; readonly target: LBModerationTarget }
  | {
      readonly type: 'termsConsent';
      /** 只有 `pending === 'enterChat'` 時為 `undefined`（提前條款沒有目標留言）。 */
      readonly target?: LBModerationTarget;
      readonly pending: LBModerationPendingAction;
    }
  | { readonly type: 'reportReason'; readonly target: LBModerationTarget }
  | {
      readonly type: 'submitting';
      readonly target: LBModerationTarget;
      readonly action: LBModerationPendingAction;
    }
  | { readonly type: 'blockList'; readonly list: LBBlockListState };

/** 操作結果（**不含文案**，文案在 reference-ui）。 */
export type LBModerationOutcome =
  | { readonly type: 'reported' }
  | { readonly type: 'blocked'; readonly name?: string }
  | { readonly type: 'unblocked' }
  /** 檢舉太頻繁（`pickBackendErrorCode(e) === 'rate_limited'`）。 */
  | { readonly type: 'rateLimited' }
  | { readonly type: 'failed' };

// MARK: - Injected seams

/** core 四個動作的注入縫（預設接 `LivebuySDK`；測試用 `Fake*` / `Capturing*`）。 */
export interface ModerationService {
  report(args: { videoId: string; commentId: string; reason: number; note?: string }): Promise<void>;
  block(args: { videoId: string; commentId: string }): Promise<LBBlockResult>;
  unblock(blockId: string): Promise<void>;
  fetchBlocked(shopId: string): Promise<LBBlockedUser[]>;
}

/**
 * 條款同意紀錄（只存裝置，後端不記錄）。`isAccepted` 可同步或非同步回傳（host 可接 AsyncStorage / MMKV 等持久化）；
 * `markAccepted` 失敗 MUST NOT 讓流程中斷（view-model 已先把同意記在記憶體）。
 *
 * 預設實作為 {@link NativeModerationTermsStore}（讀寫 core `LivebuySDK.get/setModerationTermsAccepted`，
 * 與 iOS / Android view-model 同一個裝置儲存位置，重啟後保留；原生模組缺方法時降級為記憶體行為）。
 * host 可注入任何 store（含 {@link InMemoryModerationTermsStore}），注入的一律優先。
 */
export interface ModerationTermsStore {
  isAccepted(): boolean | Promise<boolean>;
  markAccepted(): void | Promise<void>;
}

/** 預設實作：只在本 JS runtime 存活期間有效（不落地）。 */
export class InMemoryModerationTermsStore implements ModerationTermsStore {
  private accepted = false;
  isAccepted(): boolean {
    return this.accepted;
  }
  markAccepted(): void {
    this.accepted = true;
  }
}

/** {@link NativeModerationTermsStore} 需要的 core 兩個方法（形狀同 `LivebuySDK`；測試注入 fake）。 */
export interface ModerationTermsCore {
  getModerationTermsAccepted(): Promise<boolean>;
  setModerationTermsAccepted(accepted: boolean): Promise<void>;
}

/** 預設 core provider：lazy-require 真實 `LivebuySDK`；取得失敗由 store 的 try/catch 降級。 */
function defaultModerationTermsCore(): ModerationTermsCore {
  return require('livebuy-react-native').LivebuySDK;
}

/**
 * 預設條款模式 provider：每次呼叫都讀 core `LivebuySDK.getModerationTermsMode()`（同步、JS 層儲存；不快取）。
 * 取得失敗（jest / 無原生環境 / 舊 core）降級為 `sdkManaged`（維持改動前行為）。
 */
export function defaultModerationTermsMode(): LBModerationTermsMode {
  try {
    const mode = require('livebuy-react-native').LivebuySDK.getModerationTermsMode();
    return mode === 'hostManaged' ? 'hostManaged' : 'sdkManaged';
  } catch {
    return 'sdkManaged';
  }
}

function defaultTermsDiagnostic(message: string, error: unknown): void {
  if (__DEV__) console.warn(`[LivebuyUI] ${message}`, error);
}

/**
 * 預設條款同意 store（moderation-terms-persistence-rn-template）：讀寫 core 的裝置層級 API
 * （iOS `UserDefaults` / Android `SharedPreferences`，key `lb_moderation_terms_accepted`，與原生 view-model 同位置）。
 *
 * - 記憶體快取 `accepted`：`markAccepted()` 先更新快取再寫原生；寫入失敗**保留快取為已同意**（本 session 不再重問）。
 * - 原生尚未回應前 view-model 視為「未同意」（`isAccepted()` 回 Promise，載入完成才補上），寧可多問一次不漏問。
 * - 降級：原生橋接缺方法（舊 pin）/ 模組未連結 / 呼叫同步丟錯 / Promise reject → 行為等同
 *   {@link InMemoryModerationTermsStore}，不拋出、不卡住 view-model。
 */
export class NativeModerationTermsStore implements ModerationTermsStore {
  private accepted = false;

  constructor(
    private readonly coreProvider: () => ModerationTermsCore = defaultModerationTermsCore,
    private readonly diagnostic: (message: string, error: unknown) => void = defaultTermsDiagnostic,
  ) {}

  isAccepted(): boolean | Promise<boolean> {
    if (this.accepted) return true;
    let pending: Promise<boolean>;
    try {
      pending = Promise.resolve(this.coreProvider().getModerationTermsAccepted());
    } catch (e) {
      this.diagnostic('moderation terms read unavailable, using in-memory', e);
      return false;
    }
    return pending.then(
      (value) => {
        if (value === true) this.accepted = true;
        return this.accepted;
      },
      (e) => {
        this.diagnostic('moderation terms read failed, using in-memory', e);
        return this.accepted;
      },
    );
  }

  markAccepted(): Promise<void> {
    this.accepted = true;
    try {
      return Promise.resolve(this.coreProvider().setModerationTermsAccepted(true)).catch((e) => {
        this.diagnostic('moderation terms write failed, kept in-memory', e);
      });
    } catch (e) {
      this.diagnostic('moderation terms write unavailable, kept in-memory', e);
      return Promise.resolve();
    }
  }
}

/** 預設 service：lazy-require 真實 `LivebuySDK`（jest / 無原生環境下測試一律注入 fake，不會走到）。 */
export const defaultModerationService: ModerationService = {
  report: (args) => require('livebuy-react-native').LivebuySDK.reportComment(args),
  block: (args) => require('livebuy-react-native').LivebuySDK.blockUser(args),
  unblock: (blockId) => require('livebuy-react-native').LivebuySDK.unblockUser(blockId),
  fetchBlocked: (shopId) => require('livebuy-react-native').LivebuySDK.fetchBlockedUsers(shopId),
};

// MARK: - Pure logic

/** 狀態機事件（公開動作各自對應一個事件）。 */
export type LBModerationEvent =
  | { readonly type: 'openActions'; readonly target: LBModerationTarget }
  | { readonly type: 'chooseReport' }
  | { readonly type: 'chooseBlock' }
  | { readonly type: 'acceptTerms' }
  | { readonly type: 'declineTerms' }
  /** 進入主播放：提前彈條款（是否該彈由 {@link shouldPromptTerms} 決定）。 */
  | { readonly type: 'promptTermsOnEnter' }
  | { readonly type: 'beginReport' }
  | { readonly type: 'finish' }
  | { readonly type: 'cancel' }
  | { readonly type: 'openBlockList' }
  | { readonly type: 'blockListLoaded'; readonly items: readonly LBBlockedUser[] }
  | { readonly type: 'blockListFailed' }
  | { readonly type: 'unblocked'; readonly blockId: string };

const IDLE: LBModerationState = { type: 'idle' };

/**
 * PURE：狀態轉移。不合法的 (state, event) 組合回傳**原狀態（同一個參考）**（no-op）。
 * 依目前狀態分派，維持單函式複雜度。
 */
export function reduceModeration(
  state: LBModerationState,
  event: LBModerationEvent,
  termsAccepted: boolean,
): LBModerationState {
  switch (state.type) {
    case 'idle':
      return reduceIdle(state, event);
    case 'chatAction':
      return reduceChatAction(state, event, termsAccepted);
    case 'termsConsent':
      return reduceTerms(state, event);
    case 'reportReason':
      return event.type === 'beginReport'
        ? { type: 'submitting', target: state.target, action: 'report' }
        : event.type === 'cancel'
          ? IDLE
          : state;
    case 'submitting':
      return event.type === 'finish' ? IDLE : state;
    case 'blockList':
      return reduceBlockList(state, event);
  }
}

function reduceIdle(state: LBModerationState, event: LBModerationEvent): LBModerationState {
  if (event.type === 'openActions') return { type: 'chatAction', target: event.target };
  if (event.type === 'openBlockList') return { type: 'blockList', list: { type: 'loading' } };
  if (event.type === 'promptTermsOnEnter') return { type: 'termsConsent', pending: 'enterChat' };
  return state;
}

function reduceChatAction(
  state: Extract<LBModerationState, { type: 'chatAction' }>,
  event: LBModerationEvent,
  termsAccepted: boolean,
): LBModerationState {
  const target = state.target;
  if (event.type === 'cancel') return IDLE;
  if (event.type === 'chooseReport') {
    return termsAccepted
      ? { type: 'reportReason', target }
      : { type: 'termsConsent', target, pending: 'report' };
  }
  if (event.type === 'chooseBlock') {
    return termsAccepted
      ? { type: 'submitting', target, action: 'block' }
      : { type: 'termsConsent', target, pending: 'block' };
  }
  return state;
}

function reduceTerms(
  state: Extract<LBModerationState, { type: 'termsConsent' }>,
  event: LBModerationEvent,
): LBModerationState {
  if (event.type === 'declineTerms' || event.type === 'cancel') return IDLE;
  if (event.type !== 'acceptTerms') return state;
  return resumeAfterTerms(state);
}

/**
 * PURE：條款同意後接續的狀態。`enterChat` 回 `idle`（沒有待續動作）；`report` / `block` 缺 target（不應發生）時維持原狀態。
 */
function resumeAfterTerms(state: Extract<LBModerationState, { type: 'termsConsent' }>): LBModerationState {
  const target = state.target;
  if (state.pending === 'enterChat') return IDLE;
  if (target === undefined) return state;
  return state.pending === 'report'
    ? { type: 'reportReason', target }
    : { type: 'submitting', target, action: 'block' };
}

/**
 * PURE：「條款已滿足」的有效判定——host 自己處理條款（`hostManaged`）視為已滿足，否則看裝置紀錄。
 * 所有可能進入 `termsConsent` 的路徑都經它（parity iOS `effectiveTermsAccepted` / Android `termsRequirementMet`）。
 */
export function effectiveTermsAccepted(mode: LBModerationTermsMode, stored: boolean): boolean {
  return mode === 'hostManaged' || stored;
}

/**
 * PURE：是否該在「進入主播放」時提前彈條款。只有 `idle`（不打斷其他 sheet / 對話框）、商家啟用、尚未（有效）
 * 同意、本 session 未拒絕過、已進入主播放（片頭、預告倒數、載入中不算）時為 true。
 */
export function shouldPromptTerms(
  enabled: boolean,
  termsAccepted: boolean,
  declinedThisSession: boolean,
  enteredMainPlayback: boolean,
  state: LBModerationState,
): boolean {
  if (state.type !== 'idle') return false;
  return enabled && !termsAccepted && !declinedThisSession && enteredMainPlayback;
}

/**
 * PURE：由標準化播放狀態推導「是否已進入主播放」。`playing` 為真；`loading` / `startScreenPlaying`（片頭）/
 * `awaitingLive`（直播預告倒數）為假；其他（`buffering` / `paused` / `ended` / `error` 等）維持原值。
 */
export function nextEnteredMainPlayback(current: boolean, canonicalState: string): boolean {
  switch (canonicalState) {
    case 'playing':
      return true;
    case 'loading':
    case 'startScreenPlaying':
    case 'awaitingLive':
      return false;
    default:
      return current;
  }
}

/**
 * PURE：這次狀態轉移是不是使用者對條款的「拒絕」——只有明確按「暫不同意」（`declineTerms`，含檢舉 / 封鎖流程中的暫不同意）
 * 才算。同意、`cancel()` 關閉、換片 `reset()` 蓋掉都不算。
 */
export function isTermsRefusal(
  state: LBModerationState,
  event: LBModerationEvent,
  next: LBModerationState,
): boolean {
  return state.type === 'termsConsent' && next.type === 'idle' && event.type === 'declineTerms';
}

/** PURE：`termsConsent(enterChat)` 被 `cancel()` 關閉（當次跳過再判定，避免連彈）。 */
function closesEntryPrompt(state: LBModerationState, event: LBModerationEvent): boolean {
  return state.type === 'termsConsent' && state.pending === 'enterChat' && event.type === 'cancel';
}

function reduceBlockList(
  state: Extract<LBModerationState, { type: 'blockList' }>,
  event: LBModerationEvent,
): LBModerationState {
  if (event.type === 'cancel') return IDLE;
  const list = state.list;
  if (list.type === 'loading' && event.type === 'blockListLoaded') {
    return { type: 'blockList', list: itemsOrEmpty(event.items) };
  }
  if (list.type === 'loading' && event.type === 'blockListFailed') {
    return { type: 'blockList', list: { type: 'failed' } };
  }
  if (list.type === 'items' && event.type === 'unblocked') {
    return { type: 'blockList', list: itemsOrEmpty(list.items.filter((u) => u.blockId !== event.blockId)) };
  }
  return state;
}

function itemsOrEmpty(items: readonly LBBlockedUser[]): LBBlockListState {
  return items.length === 0 ? { type: 'empty' } : { type: 'items', items };
}

/**
 * PURE：從 native bridge 的 reject 物件取出後端原始 `error_code`——與 core
 * `pickBackendErrorCode`（`livebuy-react-native`）同一規則：讀 `raw.userInfo.backendErrorCode`，只有**非空字串**
 * 才回傳。此處以本地純函式實作，是因為 `pickBackendErrorCode` 住在 core 的 `LivebuySDK.ts`，值 import 會把
 * `react-native` 拉進來，在本套件的 jest 環境（`testEnvironment: node`）無法解析（見 DefaultTemplate 頂部對
 * `LBURLOpenPolicy` deep import 的同一段說明）。
 */
export function moderationBackendErrorCode(raw: unknown): string | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const userInfo = (raw as { userInfo?: unknown }).userInfo;
  if (userInfo === null || typeof userInfo !== 'object') return undefined;
  const value = (userInfo as { backendErrorCode?: unknown }).backendErrorCode;
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * PURE：錯誤 → outcome。`rate_limited` 在 core 沿用「聊天限流」錯誤（bridge 以 `LB_ERROR` reject），**必須**讀
 * backend error code；本機理由越界（原生 `serverError(400)`，無 backend code）、沒有 backend code 的限流錯誤與
 * 其他錯誤一律歸 `failed`。
 */
export function moderationOutcomeForError(error: unknown): LBModerationOutcome {
  return moderationBackendErrorCode(error) === 'rate_limited' ? { type: 'rateLimited' } : { type: 'failed' };
}

/** PURE：訊息層級的可檢舉判定——只有一般觀眾留言（`kind === 'comment'`）且帶非空 id。 */
export function isReportableMessage(kind: string, commentId: string | undefined | null): boolean {
  return kind === 'comment' && (commentId ?? '').length > 0;
}

/** PURE：訊息層級要寫進 feed 列的 moderation 身分；不可檢舉的 kind 一律 `{}`。 */
export function moderationIdentity(
  kind: string,
  id: string | undefined | null,
  author: string | undefined | null,
): { commentId?: string; author?: string } {
  if (kind !== 'comment') return {};
  const commentId = (id ?? '').length > 0 ? (id as string) : undefined;
  return {
    ...(commentId !== undefined ? { commentId } : {}),
    ...(typeof author === 'string' ? { author } : {}),
  };
}

/** PURE：feed 列是否為可檢舉 / 封鎖的一般觀眾留言（與「商家是否啟用 moderation」無關）。 */
export function isReportableFeedItem(item: FeedItem): item is ChatFeedItem {
  return (
    item.kind === 'chat' &&
    item.isHost !== true &&
    item.isAI !== true &&
    (item.commentId ?? '').length > 0
  );
}

/**
 * PURE：這一列能否開長按選單（comment-moderation-own-comment-rn-template；parity iOS / Android `canOpen`）。
 * 入口啟用、可檢舉、且作者鍵不是自己的才可長按。`&&` 短路：入口未啟用或不可檢舉時**不呼叫** `isOwnAuthor`。
 * `author` 缺（`undefined`）時仍照樣傳給 `isOwnAuthor`，由它決定（預設實作回 `false`）。
 */
export function canOpen(
  enabled: boolean,
  reportable: boolean,
  author: string | undefined,
  isOwnAuthor: (author: string | undefined) => boolean,
): boolean {
  return enabled && reportable && !isOwnAuthor(author);
}

/** 非同步探測「這個作者鍵是不是自己的」：預設呼叫 core `LivebuySDK.isOwnAuthorKey`（lazy-require）。 */
export type OwnAuthorProbe = (author: string) => Promise<boolean>;

/** 預設 probe：lazy-require 真實 `LivebuySDK`；取得失敗（jest / 無原生環境）由 {@link OwnAuthorCache} 降級為 `false`。 */
function defaultOwnAuthorProbe(author: string): Promise<boolean> {
  return require('livebuy-react-native').LivebuySDK.isOwnAuthorKey(author);
}

const OWN_AUTHOR_CACHE_LIMIT = 1000;

/**
 * 「自己的作者鍵」結果快取（comment-moderation-own-comment-rn-template D1）。
 *
 * core 的查詢是 Promise（RN bridge 非同步），而 `canOpenActions` 是同步——所以 view-model 對每個出現在 feed 的
 * `author` 非同步探測一次，結果存這裡，{@link isOwn} 同步讀。**沒命中一律當「不是自己的」**（行為同改動前）。
 *
 * - 探測失敗（同步丟錯 / reject / 非布林）一律當 `false`，不拋出、不產生 unhandled rejection。
 * - 同一 author 同時只有一個 in-flight；in-flight 期間再要求重查（{@link refresh}）會在該次結束後補查一次，
 *   避免「探測啟動後、原生才記下作者鍵」的結果過期。
 * - 結果有變（false/缺 → true）才呼叫 `onChange`。{@link clear} 之後，清空前啟動的探測結果丟棄（epoch）。
 */
export class OwnAuthorCache {
  private readonly known = new Map<string, boolean>();
  private readonly inFlight = new Set<string>();
  private readonly requeue = new Set<string>();
  private epoch = 0;

  constructor(
    private readonly probe: OwnAuthorProbe,
    private readonly onChange: () => void,
    private readonly limit: number = OWN_AUTHOR_CACHE_LIMIT,
  ) {}

  /** 同步讀：只有探測結果為 `true` 才回 `true`（缺 / 未命中 / false 皆 `false`）。 */
  isOwn(author: string | undefined | null): boolean {
    return typeof author === 'string' && this.known.get(author) === true;
  }

  /** 新 feed 項目的作者鍵：空白 / 已有結果 / 探測進行中 → 忽略，否則啟動一次探測。 */
  observe(author: string | undefined | null): void {
    if (typeof author !== 'string' || author.trim() === '') return;
    if (this.known.has(author) || this.inFlight.has(author)) return;
    this.start(author);
  }

  /** 自己送出留言成功後：對所有尚非 `true` 的作者鍵（含探測進行中者）重查（原生是在成功那一刻才新增作者鍵）。 */
  refresh(): void {
    for (const author of Array.from(this.inFlight)) this.requeue.add(author); // 啟動在「記錄」之前的探測可能過期
    for (const [author, own] of Array.from(this.known)) if (!own) this.request(author);
  }

  /** 登出 / `clearUser()`：清空所有結果並丟棄進行中的探測。回傳是否有 `true` 被清掉。 */
  clear(): boolean {
    const hadOwn = Array.from(this.known.values()).some((v) => v);
    this.epoch += 1;
    this.known.clear();
    this.inFlight.clear();
    this.requeue.clear();
    return hadOwn;
  }

  private request(author: string): void {
    if (this.inFlight.has(author)) {
      this.requeue.add(author);
      return;
    }
    this.start(author);
  }

  private start(author: string): void {
    const epoch = this.epoch;
    this.inFlight.add(author);
    let pending: Promise<unknown>;
    try {
      pending = Promise.resolve(this.probe(author));
    } catch {
      pending = Promise.resolve(false);
    }
    pending.then(
      (v) => this.settle(author, epoch, v === true),
      () => this.settle(author, epoch, false),
    );
  }

  private settle(author: string, epoch: number, own: boolean): void {
    if (epoch !== this.epoch) return;
    this.inFlight.delete(author);
    const before = this.known.get(author) === true;
    this.known.delete(author);
    this.known.set(author, own);
    if (this.known.size > this.limit) {
      const oldest = this.known.keys().next().value as string;
      this.known.delete(oldest);
    }
    if (this.requeue.delete(author)) this.start(author);
    if (before !== own) this.onChange();
  }
}

/** PURE：補充說明去頭尾空白，空字串 / 非字串 → `undefined`（超過 200 字由原生截斷）。 */
export function normalizedModerationNote(note: string | undefined | null): string | undefined {
  if (typeof note !== 'string') return undefined;
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** PURE：空字串 → `undefined`。 */
function nonEmpty(s: string | undefined | null): string | undefined {
  return (s ?? '').length === 0 ? undefined : (s as string);
}

// MARK: - View-model

/** {@link DefaultModeration} 的注入點（皆選用；預設值見各欄位）。 */
export interface DefaultModerationDeps {
  service?: ModerationService;
  termsStore?: ModerationTermsStore;
  /** 讀「當下」的 moderation config（`sdkConfig.moderation`）；預設永遠回 `undefined`（入口關閉）。 */
  configProvider?: () => LBModerationConfig | undefined;
  /**
   * 同步判斷「這個作者鍵是不是自己的」（comment-moderation-own-comment-rn-template）。預設讀 {@link OwnAuthorCache}
   * 的探測結果（未命中 → `false`）；只注入它而不注入 `ownAuthorProbe` 時，view-model 不做任何探測。
   */
  isOwnAuthor?: (author: string | undefined) => boolean;
  /** 非同步探測，預設 core `LivebuySDK.isOwnAuthorKey`；結果進 {@link OwnAuthorCache}。測試注入 fake。 */
  ownAuthorProbe?: OwnAuthorProbe;
  /**
   * 讀「當下」的條款模式（comment-moderation-adjustments-rn-template）。預設 {@link defaultModerationTermsMode}
   * （`LivebuySDK.getModerationTermsMode()`）；**每次決定時才讀**，不在建構時快取（host 可能重呼 `configure`）。
   */
  termsModeProvider?: () => LBModerationTermsMode;
}

/**
 * 留言檢舉 / 封鎖 view-model（`template.moderation`）。所有狀態改變經 {@link onMutation} 併入 template 的
 * coalesced change 通知。非同步動作回傳 Promise，由 reference-ui 直接呼叫（不必 await）。
 */
export class DefaultModeration {
  private _state: LBModerationState = IDLE;
  private _lastOutcome: LBModerationOutcome | null = null;

  /** @internal template 接線：狀態改變 → 發一次變更通知。 */
  onMutation: () => void = () => {};
  /** @internal 封鎖成功後清畫面：`(authors, commentIds)` → template 轉給 feed `removeChat`。 */
  removeFromFeed: (authors: Set<string>, commentIds: Set<string>) => void = () => {};
  /** @internal 目前影片 id（template 由 `VIDEO_OPEN` 追蹤的 `currentVideoId`）。 */
  videoIdProvider: () => string = () => '';
  /** @internal 目前頻道所屬商家 id（template 的 `handleChannelShopId`）。 */
  shopIdProvider: () => string = () => '';

  private readonly service: ModerationService;
  private readonly termsStore: ModerationTermsStore;
  private readonly configProvider: () => LBModerationConfig | undefined;
  private readonly isOwnAuthor: (author: string | undefined) => boolean;
  private readonly ownAuthors: OwnAuthorCache;
  /** 只有走預設判斷（讀快取）或明確注入 probe 時才探測。 */
  private readonly probesOwnAuthors: boolean;
  private readonly termsModeProvider: () => LBModerationTermsMode;
  private termsAccepted = false;
  /** 條款同意紀錄是非同步 store 且尚未回來：此期間不提前提示（避免對已同意的使用者誤彈）。 */
  private termsLoading = false;
  /** 本 session（本實例）使用者是否明確按過「暫不同意」；不持久化。 */
  private declinedTermsThisSession = false;
  /** 是否已進入主播放（由 template 餵入的標準化播放狀態推導；片頭 / 預告 / 載入中為 false）。 */
  private enteredMainPlayback = false;
  /** 本 session 已檢舉成功的 commentId，供直播回聲 / 回放重建 / 還原快照過濾。 */
  private readonly reportedCommentIds = new Set<string>();
  /** 本 session 已封鎖的作者鍵（blockId → authors），供換片還原快照 / 回放重建 / 即時 push 過濾。 */
  private readonly blockedAuthorsByBlockId = new Map<string, Set<string>>();

  constructor(deps: DefaultModerationDeps = {}) {
    this.service = deps.service ?? defaultModerationService;
    this.termsStore = deps.termsStore ?? new NativeModerationTermsStore();
    this.configProvider = deps.configProvider ?? (() => undefined);
    this.termsModeProvider = deps.termsModeProvider ?? defaultModerationTermsMode;
    this.ownAuthors = new OwnAuthorCache(deps.ownAuthorProbe ?? defaultOwnAuthorProbe, () => this.onMutation());
    this.isOwnAuthor = deps.isOwnAuthor ?? ((author) => this.ownAuthors.isOwn(author));
    this.probesOwnAuthors = deps.isOwnAuthor === undefined || deps.ownAuthorProbe !== undefined;
    this.loadTermsAccepted();
  }

  // MARK: State

  get state(): LBModerationState {
    return this._state;
  }

  /** 最近一次操作結果；reference-ui 顯示後呼叫 {@link clearOutcome}。 */
  get lastOutcome(): LBModerationOutcome | null {
    return this._lastOutcome;
  }

  // MARK: Config-derived flags

  /** 入口總開關：只有 `sdkConfig.moderation?.enabled === true` 才為 true（缺 / false 全部關閉）。 */
  get isModerationEnabled(): boolean {
    return this.configProvider()?.enabled === true;
  }

  /** 直播底部列 ⋯ 鈕（取代分享鈕、分享收進選單）只在啟用時顯示。 */
  get showsMoreButton(): boolean {
    return this.isModerationEnabled;
  }

  get contactEmail(): string | undefined {
    return nonEmpty(this.configProvider()?.contactEmail);
  }

  get termsUrl(): string | undefined {
    return nonEmpty(this.configProvider()?.termsUrl);
  }

  get reportReasons(): readonly LBModerationReportReason[] {
    return this.configProvider()?.reportReasons ?? [];
  }

  /** 條款是否已滿足（`hostManaged` 或裝置已同意）；模式每次呼叫時才讀。 */
  get hasAcceptedTerms(): boolean {
    return effectiveTermsAccepted(this.termsModeProvider(), this.termsAccepted);
  }

  /**
   * 這一列能否開長按選單：啟用 **且** 為一般觀眾留言 **且** 作者鍵不是自己的（{@link canOpen}）。
   * 同步；「是不是自己的」讀探測結果快取，未命中保守視為非自己（見 {@link OwnAuthorCache}）。
   */
  canOpenActions(item: FeedItem): boolean {
    const author = item.kind === 'chat' ? item.author : undefined;
    return canOpen(this.isModerationEnabled, isReportableFeedItem(item), author, this.isOwnAuthor);
  }

  // MARK: Own-author probing（@internal，由 template 接線）

  /** 新進 feed 的留言作者鍵：入口啟用時才探測（未啟用不增加 bridge 往返）。@internal */
  observeAuthor(author: string | undefined | null): void {
    if (!this.probesOwnAuthors || !this.isModerationEnabled) return;
    this.ownAuthors.observe(author);
  }

  /** 一批作者鍵（還原快照 / 入口啟用時補探測）。@internal */
  observeAuthors(authors: Iterable<string | undefined | null>): void {
    for (const a of authors) this.observeAuthor(a);
  }

  /** 自己送出留言成功（`VIDEO_COMMENT`）→ 對尚非自己的作者鍵重查。@internal */
  refreshOwnAuthors(): void {
    if (!this.probesOwnAuthors || !this.isModerationEnabled) return;
    this.ownAuthors.refresh();
  }

  /** 登出 / `clearUser()`（`AUTH_STATE_CHANGED` `logged_out`）→ 清空探測結果；有 `true` 被清掉才通知。@internal */
  clearOwnAuthors(): void {
    if (this.ownAuthors.clear()) this.onMutation();
  }

  // MARK: Chat action → report / block

  /** 長按留言 → 選單。未啟用或不可檢舉 → no-op。 */
  openActions(item: FeedItem): void {
    if (!this.canOpenActions(item) || !isReportableFeedItem(item)) return;
    const target: LBModerationTarget = {
      commentId: item.commentId as string,
      author: item.author,
      name: item.userName,
      text: item.text,
    };
    this._lastOutcome = null;
    this.apply({ type: 'openActions', target });
  }

  /** 目前是否已進入主播放（唯讀；供測試與 template 判斷）。@internal */
  get hasEnteredMainPlayback(): boolean {
    return this.enteredMainPlayback;
  }

  /**
   * template 收到標準化播放狀態通知時呼叫：更新「是否已進入主播放」，並在每一次 `playing` 通知時判定提前條款。@internal
   */
  handlePlayerState(canonicalState: string): void {
    this.enteredMainPlayback = nextEnteredMainPlayback(this.enteredMainPlayback, canonicalState);
    if (canonicalState === 'playing') this.evaluateEntryPrompt();
  }

  /**
   * 進入主播放時由 {@link handlePlayerState} 呼叫（回到 `idle`、非同步同意紀錄載入完成也會再判定）：商家啟用、條款
   * 尚未滿足（含 `hostManaged`）、本 session 未拒絕過、已進入主播放時，進 `termsConsent(enterChat)`。非 `idle` 時不打斷。@internal
   */
  evaluateEntryPrompt(): void {
    if (this._state.type !== 'idle' || this.declinedTermsThisSession || this.termsLoading) return;
    if (!this.isModerationEnabled || this.hasAcceptedTerms) return;
    const prompt = shouldPromptTerms(true, false, false, this.enteredMainPlayback, this._state);
    if (prompt) this.apply({ type: 'promptTermsOnEnter' });
  }

  /** 選「檢舉」：首次需先條款同意，之後進理由畫面。 */
  chooseReport(): void {
    this.apply({ type: 'chooseReport' });
  }

  /** 選「封鎖」：首次需先條款同意，已同意則直接呼叫 core。 */
  async chooseBlock(): Promise<void> {
    this.apply({ type: 'chooseBlock' });
    await this.runBlockIfSubmitting();
  }

  /** 條款「同意」：寫入裝置紀錄並接續原動作（檢舉 → 理由畫面；封鎖 → 呼叫 core；提前條款 → 回 `idle`）。 */
  async acceptTerms(): Promise<void> {
    if (this._state.type !== 'termsConsent') return;
    this.markTermsAccepted();
    this.apply({ type: 'acceptTerms' });
    await this.runBlockIfSubmitting();
  }

  /** 條款「不同意」：取消原動作（不寫紀錄）；本 session 內不再提前詢問。 */
  declineTerms(): void {
    this.apply({ type: 'declineTerms' });
  }

  /** 理由畫面送出（`reason` 為 `reportReasons` 的 id；越界由 core 失敗 → `failed`）。 */
  async submitReport(reason: number, note?: string): Promise<void> {
    const state = this._state;
    if (state.type !== 'reportReason') return;
    this.apply({ type: 'beginReport' });
    const trimmedNote = normalizedModerationNote(note);
    try {
      await this.service.report({
        videoId: this.videoIdProvider(),
        commentId: state.target.commentId,
        reason,
        ...(trimmedNote !== undefined ? { note: trimmedNote } : {}),
      });
      this.hideReportedComment(state.target.commentId);
      this.finish({ type: 'reported' });
    } catch (e) {
      this.finish(moderationOutcomeForError(e));
    }
  }

  /** 關閉任何選單 / 對話框 / 封鎖名單（送出中不可取消）。 */
  cancel(): void {
    this.apply({ type: 'cancel' });
  }

  clearOutcome(): void {
    if (this._lastOutcome === null) return;
    this._lastOutcome = null;
    this.onMutation();
  }

  /** 檢舉成功：記下 id 並從畫面移除該則（只動聊天列；冪等）。送出中換片仍要記，之後還原快照才濾得掉。 */
  private hideReportedComment(commentId: string): void {
    this.reportedCommentIds.add(commentId);
    this.removeFromFeed(new Set(), new Set([commentId]));
  }

  private async runBlockIfSubmitting(): Promise<void> {
    const state = this._state;
    if (state.type !== 'submitting' || state.action !== 'block') return;
    const target = state.target;
    try {
      const result = await this.service.block({
        videoId: this.videoIdProvider(),
        commentId: target.commentId,
      });
      this.rememberBlocked(result);
      const authors = new Set<string>(result.authors);
      if (target.author !== undefined) authors.add(target.author);
      this.removeFromFeed(authors, new Set([target.commentId]));
      this.finish({ type: 'blocked', name: target.name });
    } catch (e) {
      this.finish(moderationOutcomeForError(e));
    }
  }

  private rememberBlocked(result: LBBlockResult): void {
    const set = this.blockedAuthorsByBlockId.get(result.blockId) ?? new Set<string>();
    for (const a of result.authors) set.add(a);
    this.blockedAuthorsByBlockId.set(result.blockId, set);
  }

  // MARK: Block list

  /** 開封鎖名單（取目前 shop 的名單）；未啟用 → no-op。 */
  async openBlockList(): Promise<void> {
    if (!this.isModerationEnabled) return;
    this._lastOutcome = null;
    this.apply({ type: 'openBlockList' });
    const state = this._state;
    if (state.type !== 'blockList' || state.list.type !== 'loading') return;
    try {
      const items = await this.service.fetchBlocked(this.shopIdProvider());
      this.apply({ type: 'blockListLoaded', items });
    } catch (e) {
      this.apply({ type: 'blockListFailed' });
      this.setOutcome(moderationOutcomeForError(e));
    }
  }

  /** 解除封鎖；成功後從列表移除並同步本 session 的封鎖作者集合。 */
  async unblock(blockId: string): Promise<void> {
    const state = this._state;
    if (state.type !== 'blockList' || state.list.type !== 'items') return;
    try {
      await this.service.unblock(blockId);
      this.blockedAuthorsByBlockId.delete(blockId);
      this.apply({ type: 'unblocked', blockId });
      this.setOutcome({ type: 'unblocked' });
    } catch (e) {
      this.setOutcome(moderationOutcomeForError(e));
    }
  }

  // MARK: Session helpers

  /** 作者是否已被本 session 封鎖（換片還原快照 / 回放重建 / 即時 push 用，補伺服器過濾前的縫隙）。@internal */
  isAuthorBlocked(author: string | undefined | null): boolean {
    if (typeof author !== 'string') return false;
    for (const set of this.blockedAuthorsByBlockId.values()) if (set.has(author)) return true;
    return false;
  }

  /** 留言是否已被本 session 檢舉成功（直播回聲 / 回放重建 / 還原快照過濾用）。@internal */
  isCommentReported(commentId: string | undefined | null): boolean {
    return typeof commentId === 'string' && this.reportedCommentIds.has(commentId);
  }

  /** 本 session 已檢舉的留言 id（還原快照前過濾用）。@internal */
  get reportedIds(): ReadonlySet<string> {
    return this.reportedCommentIds;
  }

  /** 把一組作者中「本 session 已封鎖」的挑出來（還原快照後清畫面用）。@internal */
  blockedAmong(authors: Iterable<string | undefined>): Set<string> {
    const out = new Set<string>();
    for (const a of authors) if (a !== undefined && this.isAuthorBlocked(a)) out.add(a);
    return out;
  }

  /**
   * 換片 / 釋放：回到 `idle`（目標留言屬於上一支影片）。封鎖作者集合是使用者層級，**保留**。
   * `notify = false` 供 template `clear()` 使用——它本身固定只發一次 coalesced 通知。@internal
   */
  reset(notify = true): void {
    this.enteredMainPlayback = false; // 任何換片都清（在「已 idle 且無 outcome」的提早返回之前）
    if (this._state.type === 'idle' && this._lastOutcome === null) return;
    this._state = IDLE;
    this._lastOutcome = null;
    if (notify) this.onMutation();
  }

  // MARK: Private

  private apply(event: LBModerationEvent): void {
    const prev = this._state;
    const next = reduceModeration(prev, event, this.hasAcceptedTerms);
    if (next === prev) return;
    if (isTermsRefusal(prev, event, next)) this.declinedTermsThisSession = true;
    // `cancel()` 關閉提前條款：只收起對話框，當次不重判（避免連彈），等下一次 `playing` 通知再判定。
    const skipReevaluate = closesEntryPrompt(prev, event);
    this._state = next;
    this.onMutation();
    if (next.type === 'idle' && !skipReevaluate) this.evaluateEntryPrompt();
  }

  /** 送出結束：只有仍在 `submitting`（沒被換片 reset 掉）才回報結果並回 idle。 */
  private finish(outcome: LBModerationOutcome): void {
    if (this._state.type !== 'submitting') return;
    this._lastOutcome = outcome;
    this.apply({ type: 'finish' });
  }

  private setOutcome(outcome: LBModerationOutcome): void {
    this._lastOutcome = outcome;
    this.onMutation();
  }

  /** 讀既有同意紀錄：同步 store 立即生效；非同步 store 回來後補上（失敗保持未同意）。 */
  private loadTermsAccepted(): void {
    let value: boolean | Promise<boolean>;
    try {
      value = this.termsStore.isAccepted();
    } catch {
      return;
    }
    if (typeof value === 'boolean') {
      this.termsAccepted = value;
      return;
    }
    this.termsLoading = true;
    value.then(
      (accepted) => this.settleTermsLoad(accepted === true),
      () => this.settleTermsLoad(false),
    );
  }

  /** 非同步同意紀錄回來：已同意 → 補上並通知；未同意 → 補判定提前條款（載入期間被略過的 feed 變動）。 */
  private settleTermsLoad(accepted: boolean): void {
    this.termsLoading = false;
    if (accepted && !this.termsAccepted) {
      this.termsAccepted = true;
      this.onMutation();
      return;
    }
    this.evaluateEntryPrompt();
  }

  /** 先記在記憶體（流程不被持久化卡住），再寫 store；寫入失敗只吞掉。 */
  private markTermsAccepted(): void {
    this.termsAccepted = true;
    try {
      const r = this.termsStore.markAccepted();
      if (r !== undefined && typeof (r as Promise<void>).catch === 'function') {
        (r as Promise<void>).catch(() => {});
      }
    } catch {
      // 持久化失敗不影響本次流程。
    }
  }
}
