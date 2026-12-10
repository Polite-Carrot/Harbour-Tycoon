import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createNewGame } from '../../sim/engine';
import { FEEDBACK_CONFIG, REVIEW_CONFIG } from '../config';
import { autoId, buildRequest } from '../feedback';
import { REVIEW_KEY, createReview, readStored } from '../review';
import { marksOf, milestonesBetween } from '../milestones';
import { agpMajor, patchInAppReviewGradle } from '../../../scripts/sync-dependencies.mjs';

const DAY = 86_400_000;

function setup({
  stored = { launches: 1 } as object | undefined,
  raw,
  platform = 'ios' as 'ios' | 'android' | null,
  calm = true,
  config = {},
  ask = false,
}: { stored?: object; raw?: string; platform?: 'ios' | 'android' | null; calm?: boolean; config?: Partial<typeof REVIEW_CONFIG>; ask?: boolean } = {}) {
  const storage = new Map<string, string>();
  if (raw !== undefined) storage.set(REVIEW_KEY, raw);
  else if (stored) storage.set(REVIEW_KEY, JSON.stringify(stored));
  let clock = Date.UTC(2026, 11, 3, 12);
  let adAt = 0;
  const calls: string[] = [];
  const events: [string, Record<string, unknown>][] = [];
  const asked: number[] = [];
  const timers: ((() => void) | null)[] = [];
  const state = { calm };
  const R = createReview({
    platform: () => platform,
    plugin: () => (platform ? { requestReview: async () => void calls.push('requestReview') } : null),
    storage: {
      getItem: async (k) => storage.get(k) ?? null,
      setItem: async (k, v) => void storage.set(k, v),
    },
    lastAdAt: () => adAt,
    track: (n, p) => events.push([n, p]),
    config: { ...REVIEW_CONFIG, ...config },
    now: () => clock,
    // Timers run when the test says so.
    setTimer: (fn) => timers.push(fn),
    clearTimer: (id) => {
      if (typeof id === 'number') timers[id - 1] = null;
    },
  });
  R.init({ isCalm: () => state.calm, onAsk: ask ? (g) => void asked.push(g) : undefined });
  const settle = async () => {
    for (let k = 0; k < 3; k++) {
      const due = timers.splice(0);
      due.forEach((f) => f?.());
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  /** Finish `n` milestones, then the harbour becomes calm. */
  const finish = async (n = 1) => {
    for (let i = 0; i < n; i++) await R.noteGameFinished();
    R.atCalm();
    await settle();
  };
  return {
    R, calls, events, asked, state, settle, finish,
    tick: (ms: number) => void (clock += ms),
    adAt: (t: number) => void (adAt = t),
    now: () => clock,
    saved: () => JSON.parse(storage.get(REVIEW_KEY) ?? 'null'),
  };
}

describe('review pop-up scheduling', () => {
  it('asks after the 25th milestone, not the 24th', async () => {
    const f = setup();
    await f.finish(24);
    expect(f.calls).toHaveLength(0);
    await f.finish(1);
    expect(f.calls).toEqual(['requestReview']);
    expect(f.events).toEqual([['review_prompt', { action: 'requested' }]]);
  });

  it('never on the first launch', async () => {
    const f = setup({ raw: '' });
    await f.finish(30);
    expect(f.calls).toHaveLength(0);
    expect(f.saved().launches).toBe(1);
  });

  it('at most once in 30 days', async () => {
    const f = setup();
    await f.finish(25);
    expect(f.calls).toHaveLength(1);
    f.tick(29 * DAY);
    await f.finish(1);
    expect(f.calls).toHaveLength(1);
    f.tick(2 * DAY);
    await f.finish(1);
    expect(f.calls).toHaveLength(2);
  });

  it('not within 90 seconds of an ad finishing', async () => {
    const f = setup();
    f.adAt(f.now() - 60_000);
    await f.finish(25);
    expect(f.calls).toHaveLength(0);
    f.tick(31_000);
    await f.finish(1);
    expect(f.calls).toHaveLength(1);
  });

  it('another card on the way back waits for the next milestone', async () => {
    const f = setup();
    for (let i = 0; i < 25; i++) await f.R.noteGameFinished();
    f.R.noteOtherCard();
    f.R.atCalm();
    await f.settle();
    expect(f.calls).toHaveLength(0);
    await f.finish(1);
    expect(f.calls).toHaveLength(1);
  });

  it('a card that comes up during the calm delay cancels it', async () => {
    const f = setup();
    for (let i = 0; i < 25; i++) await f.R.noteGameFinished();
    f.R.atCalm();
    f.R.noteOtherCard();
    await f.settle();
    expect(f.calls).toHaveLength(0);
  });

  it('never over a window: waits until the harbour is calm', async () => {
    const f = setup({ calm: false });
    await f.finish(25);
    expect(f.calls).toHaveLength(0);
    f.state.calm = true;
    f.R.atCalm();
    await f.settle();
    expect(f.calls).toHaveLength(1);
  });

  it('broken or impossible storage reads as "never asked"', async () => {
    expect(readStored('{not json', Date.now())).toEqual({ launches: 0, lastAt: 0, requests: 0, finished: 0 });
    expect(readStored(JSON.stringify({ launches: -3, lastAt: Date.now() + 9 * DAY, finished: 'x' }), Date.now())).toEqual({
      launches: 0, lastAt: 0, requests: 0, finished: 0,
    });
    const f = setup({ raw: '{"launches":"two",' });
    await f.R.ready;
    expect(f.saved().launches).toBe(1);
  });

  it('the count and launches carry over between launches', async () => {
    const f = setup({ stored: { launches: 4, finished: 24, lastAt: 0 } });
    await f.finish(1);
    expect(f.calls).toHaveLength(1);
    expect(f.saved()).toMatchObject({ launches: 5, finished: 25, requests: 1 });
  });

  it('web: never asks', async () => {
    const f = setup({ platform: null });
    await f.finish(40);
    expect(f.calls).toHaveLength(0);
  });

  it('debugForce asks at the first calm moment of a launch, even the first, then not again', async () => {
    const f = setup({ raw: '', config: { debugForce: true } });
    f.R.atCalm();
    await f.settle();
    expect(f.calls).toHaveLength(1);
    f.R.atCalm();
    await f.settle();
    expect(f.calls).toHaveLength(1);
  });

  it('records the ask before calling the store, so a failure never makes it ask twice', async () => {
    const f = setup();
    await f.finish(25);
    expect(f.saved().lastAt).toBe(f.now());
  });
});

describe('"Enjoying the game?"', () => {
  it('iOS asks our question first; Yes calls the sheet', async () => {
    const f = setup({ ask: true });
    await f.finish(25);
    expect(f.asked).toEqual([25]);
    expect(f.calls).toHaveLength(0);
    expect(f.saved().requests).toBe(1);
    f.R.answer(true);
    await f.settle();
    expect(f.calls).toEqual(['requestReview']);
    expect(f.events.map((e) => e[0])).toEqual(['review_ask', 'review_answer', 'review_prompt']);
  });

  it('Not really and a dismissal never call the sheet, and both count as asked', async () => {
    for (const answer of [false, null]) {
      const f = setup({ ask: true });
      await f.finish(25);
      f.R.answer(answer);
      await f.settle();
      expect(f.calls).toHaveLength(0);
      f.tick(DAY);
      await f.finish(1);
      expect(f.asked).toHaveLength(1);
    }
  });

  it('Android goes straight to Google\'s card, with no question', async () => {
    const f = setup({ platform: 'android', ask: true });
    await f.finish(25);
    expect(f.asked).toHaveLength(0);
    expect(f.calls).toEqual(['requestReview']);
  });
});

describe('feedback request', () => {
  const info = { platform: 'ios', appVersion: '1.0 (3)', osVersion: 'iOS 18.1', deviceModel: 'iPhone15,2', locale: 'en-GB' };
  it('creates one document with exactly the fields the rules allow, never an email', () => {
    const req = buildRequest('Great game', info, 3.7, 'A'.repeat(20));
    const w = req.body.writes[0];
    expect(req.url).toBe(
      `https://firestore.googleapis.com/v1/projects/harbour-tycoon/databases/(default)/documents:commit?key=${FEEDBACK_CONFIG.firebase.apiKeys.ios}`,
    );
    expect(w.update.name).toMatch(/\/documents\/feedback\/A{20}$/);
    expect(Object.keys(w.update.fields).sort()).toEqual(
      ['appVersion', 'deviceModel', 'gameId', 'levelReached', 'locale', 'message', 'osVersion', 'platform'],
    );
    expect(w.update.fields.levelReached).toEqual({ integerValue: '3' });
    expect(w.update.fields.gameId).toEqual({ stringValue: 'harbour-tycoon' });
    expect(w.currentDocument).toEqual({ exists: false });
    expect(w.updateTransforms).toEqual([{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]);
  });
  it('uses each platform\'s key, the iOS one on the website', () => {
    const k = FEEDBACK_CONFIG.firebase.apiKeys;
    expect(buildRequest('x', { ...info, platform: 'android' }, 1, 'id').url).toContain(k.android);
    expect(buildRequest('x', { ...info, platform: 'web' }, 1, 'id').url).toContain(k.web);
  });
  it('document IDs are 20 alphanumerics', () => {
    expect(autoId()).toMatch(/^[A-Za-z0-9]{20}$/);
  });
});

describe('what counts as a finished milestone', () => {
  const base = () => marksOf(createNewGame(0));
  it('the daily bonus, each daily contract, each new port, a sale and an Empire each count once', () => {
    const a = base();
    expect(milestonesBetween(a, { ...a, lastLoginDay: 100 })).toBe(1);
    expect(milestonesBetween(a, { ...a, contractsClaimed: 2 })).toBe(2);
    expect(milestonesBetween(a, { ...a, ports: 2 })).toBe(1);
    expect(milestonesBetween({ ...a, ports: 6 }, { ...a, ports: 1, resets: 1 })).toBe(1);
    expect(milestonesBetween({ ...a, ports: 6 }, { ...a, ports: 1, founded: 1 })).toBe(1);
  });

  it('a new day, a sale resetting ports, or Reset save counts nothing extra', () => {
    const a = { ...base(), contractsDay: 5, contractsClaimed: 3, ports: 4, resets: 2, lastLoginDay: 5 };
    expect(milestonesBetween(a, { ...a, contractsDay: 6, contractsClaimed: 0 })).toBe(0);
    expect(milestonesBetween(a, base())).toBe(0);
  });
});

describe('AGP 9 patch for in-app-review', () => {
  function project(agp: string) {
    const dir = mkdtempSync(join(tmpdir(), 'agp-'));
    mkdirSync(join(dir, 'android'), { recursive: true });
    writeFileSync(join(dir, 'android/build.gradle'), `classpath 'com.android.tools.build:gradle:${agp}'`);
    const plugin = join(dir, 'node_modules/@capacitor-community/in-app-review/android');
    mkdirSync(plugin, { recursive: true });
    writeFileSync(join(plugin, 'build.gradle'), "proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'");
    return { dir, read: () => readFileSync(join(plugin, 'build.gradle'), 'utf8') };
  }
  it('patches on AGP 9 and later, once', () => {
    const p = project('9.3.2');
    expect(agpMajor(p.dir)).toBe(9);
    expect(patchInAppReviewGradle(p.dir)).toBe(true);
    expect(p.read()).toContain("proguard-android-optimize.txt'");
    expect(patchInAppReviewGradle(p.dir)).toBe(false);
  });
  it('leaves older AGP alone', () => {
    const p = project('8.7.3');
    expect(patchInAppReviewGradle(p.dir)).toBe(false);
    expect(p.read()).toContain("getDefaultProguardFile('proguard-android.txt')");
  });
});
