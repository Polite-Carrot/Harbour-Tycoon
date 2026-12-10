import { REVIEW_CONFIG, type ReviewConfig } from './config';

/**
 * The stores' own rating pop-up: Apple's StoreKit sheet on iOS, Google Play's
 * in-app review card on Android, through @capacitor-community/in-app-review.
 * On iOS our question, "Enjoying the game?", comes first: Yes calls Apple's
 * sheet, Not really opens the private feedback form. Android goes straight to
 * Google's card (Google forbids anything before it). No stars, never the store
 * page. The same rules as Color Match & Merge's js/review.js.
 *
 * It is asked for once the harbour is calm again (no window, card, ad or
 * tutorial step open) after the player finished a milestone, when:
 *   - that milestone was at least the minGamesFinished-th (25), all kinds
 *     together;
 *   - the app has been opened at least minLaunches times (never on the first);
 *   - no other card (an ad, the "While you were away" report) came up on the
 *     way back to the harbour: then it waits for the next milestone;
 *   - no ad finished in the last minSecondsAfterAd (90);
 *   - it has not asked in the last minDaysBetween days (30).
 * Never over a window, never on the website. Neither store says whether the
 * pop-up showed, so there is no "answered" state: only when it last asked.
 *
 * Stored apart from the game save, so "Reset save" leaves it.
 */

const DAY = 24 * 60 * 60 * 1000;
export const REVIEW_KEY = 'harbour-tycoon/review/v1';

export interface StorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface InAppReviewLike {
  requestReview(): Promise<void>;
}

export interface ReviewDeps {
  /** 'ios' | 'android' in the apps, null on the website. */
  platform: () => 'ios' | 'android' | null;
  /** The InAppReview plugin, or null where there is none. */
  plugin: () => InAppReviewLike | null;
  storage: StorageLike;
  /** When the last ad finished (epoch ms), or 0. */
  lastAdAt: () => number;
  track?: (name: string, params: Record<string, string | number | boolean>) => void;
  config?: ReviewConfig;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

/** What is kept between launches. */
interface Stored {
  launches: number;
  lastAt: number;
  requests: number;
  /** Milestones finished, all kinds, over the life of the install. */
  finished: number;
}

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/**
 * Anything missing, mangled or impossible (a negative count, a time in the
 * future) is read as "never", so broken storage can delay the pop-up but
 * never block it for good.
 */
export function readStored(raw: string | null, now: number): Stored {
  const m: Stored = { launches: 0, lastAt: 0, requests: 0, finished: 0 };
  try {
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (v && typeof v === 'object') {
      if (isCount(v.launches)) m.launches = Math.floor(v.launches);
      if (isCount(v.requests)) m.requests = Math.floor(v.requests);
      if (isCount(v.finished)) m.finished = Math.floor(v.finished);
      if (isCount(v.lastAt) && v.lastAt <= now + DAY) m.lastAt = v.lastAt;
    }
  } catch {
    // Read as "never asked".
  }
  return m;
}

export type BlockReason = 'web' | 'no-finished-game' | 'first-launch' | 'ad' | 'waiting' | '';

export function createReview(deps: ReviewDeps) {
  const cfg = deps.config ?? REVIEW_CONFIG;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>));

  let mem: Stored = { launches: 0, lastAt: 0, requests: 0, finished: 0 };
  /** A finished milestone that may lead to the pop-up, until another card comes up first. */
  let pending = !!cfg.debugForce;
  let forcedOnce = false;
  let timer: unknown = null;
  let isCalm: () => boolean = () => false;
  /** Shows "Enjoying the game?" (iOS); without it iOS goes straight to the sheet. */
  let onAsk: ((games: number) => void) | null = null;

  const write = () => deps.storage.setItem(REVIEW_KEY, JSON.stringify(mem)).catch(() => undefined);

  /** Counts this launch. Everything else waits for it. */
  const ready: Promise<void> = (async () => {
    let raw: string | null = null;
    try {
      raw = await deps.storage.getItem(REVIEW_KEY);
    } catch {
      // Read as "never".
    }
    mem = readStored(raw, now());
    mem.launches += 1;
    await write();
  })();

  /** The reason it would not ask right now, or '' when it would. Whether the harbour is calm is checked separately. */
  function blockedBy(at: number): BlockReason {
    if (!deps.platform()) return 'web';
    if (!pending) return 'no-finished-game';
    if (cfg.debugForce && !forcedOnce) return '';
    if (mem.launches < cfg.minLaunches) return 'first-launch';
    const ad = deps.lastAdAt();
    if (ad && at - ad < cfg.minSecondsAfterAd * 1000) return 'ad';
    if (mem.lastAt && at - mem.lastAt < cfg.minDaysBetween * DAY) return 'waiting';
    return '';
  }

  /** A milestone was just finished. */
  async function noteGameFinished() {
    await ready;
    mem.finished += 1;
    await write();
    pending = mem.finished >= cfg.minGamesFinished || !!cfg.debugForce;
  }

  /** A card other than ours came up (an ad, the offline report): wait for the next milestone. */
  function noteOtherCard() {
    if (!cfg.debugForce || forcedOnce) pending = false;
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  async function request(): Promise<boolean> {
    const plugin = deps.plugin();
    if (!plugin) return false;
    pending = false;
    if (cfg.debugForce) forcedOnce = true;
    // Recorded before the call: if it throws, asking again at the next calm
    // moment would be worse than having asked once fewer.
    mem.lastAt = now();
    mem.requests += 1;
    await write();
    if (deps.platform() === 'ios' && onAsk) {
      onAsk(mem.finished);
      deps.track?.('review_ask', { games: mem.finished });
      return true;
    }
    return storeSheet();
  }

  async function storeSheet(): Promise<boolean> {
    const plugin = deps.plugin();
    if (!plugin) return false;
    deps.track?.('review_prompt', { action: 'requested' });
    try {
      await plugin.requestReview();
      return true;
    } catch {
      return false;
    }
  }

  /** The answer to "Enjoying the game?": Yes calls Apple's sheet; null is a dismissal, which still counts as asked. */
  function answer(enjoying: boolean | null) {
    deps.track?.('review_answer', enjoying === null ? { enjoying: 'dismissed' } : { enjoying });
    if (enjoying) void storeSheet();
  }

  /** Call whenever the harbour may have become calm. Asks after calmDelayMs if it still is and nothing blocks. */
  function atCalm() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!pending || !deps.platform()) return;
    timer = setTimer(() => {
      timer = null;
      void (async () => {
        await ready;
        if (!isCalm()) return;
        const why = blockedBy(now());
        if (why) {
          // Inside the 30 days, or on the first launch, every later
          // milestone this launch would be refused too.
          if (why === 'waiting' || why === 'first-launch') pending = false;
          return;
        }
        await request();
      })();
    }, cfg.calmDelayMs);
  }

  return {
    ready,
    /** isCalm: true when the harbour shows with nothing over it. onAsk: show "Enjoying the game?" (iOS). */
    init(opts: { isCalm: () => boolean; onAsk?: (games: number) => void }) {
      isCalm = opts.isCalm;
      onAsk = opts.onAsk ?? null;
    },
    noteGameFinished,
    answer,
    noteOtherCard,
    atCalm,
    /** Debug: why it would or would not ask now. */
    state: () => ({ stored: { ...mem }, pending, calm: isCalm(), now: blockedBy(now()) || 'would ask' }),
    /** Debug: ask now, whatever the rules say. */
    debugShow: () => {
      pending = true;
      return request();
    },
  };
}

export type Review = ReturnType<typeof createReview>;
