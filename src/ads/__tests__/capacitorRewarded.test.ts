import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type { UnityAdsClient } from '@politecarrot/capacitor-unity-ads';
import { createCapacitorRewarded } from '../capacitorRewarded';

const { createUnityAds } = createRequire(import.meta.url)('@politecarrot/capacitor-unity-ads') as typeof import('@politecarrot/capacitor-unity-ads');

/** A fake native Unity plugin behind the real shared JS client. */
function fakeNative(platform: 'ios' | 'android', opts: { loaded?: boolean; rewarded?: boolean; att?: string } = {}) {
  const calls: unknown[] = [];
  const plugin = {
    trackingAuthorizationStatus: async () => ({ status: opts.att ?? 'notDetermined' }),
    requestTrackingAuthorization: async () => ({ status: opts.att ?? 'denied' }),
    setConsent: async (o: { granted: boolean }) => void calls.push(['setConsent', o.granted]),
    initialize: async (o: { gameId: string; testMode: boolean }) => void calls.push(['initialize', o.gameId, o.testMode]),
    prepareRewarded: async (o: { placementId: string }) => {
      calls.push(['prepareRewarded', o.placementId]);
      return { loaded: opts.loaded ?? true };
    },
    showRewarded: async () => {
      calls.push(['showRewarded']);
      return { shown: true, rewarded: opts.rewarded ?? true, finishState: opts.rewarded === false ? 'skipped' : 'completed' };
    },
  };
  const capacitor = { isNativePlatform: () => true, getPlatform: () => platform, registerPlugin: () => plugin };
  return { capacitor, calls };
}

// The production IDs (src/ads/config.ts); the client is built the way src/ads/unity.ts builds it.
const IOS = { gameId: '800406628', rewarded: 'BP_Rewarded_iOS' };
const ANDROID = { gameId: '800406629', rewarded: 'BP_Rewarded_Android' };

function client(platform: 'ios' | 'android', opts?: Parameters<typeof fakeNative>[1]) {
  const native = fakeNative(platform, opts);
  const c: UnityAdsClient = createUnityAds({ [platform]: platform === 'ios' ? IOS : ANDROID, testMode: false, capacitor: native.capacitor });
  return { c, calls: native.calls };
}

describe('Capacitor rewarded ads', () => {
  it('nothing starts before the first-launch question is answered', async () => {
    const { c, calls } = client('android');
    const ads = createCapacitorRewarded(c, async () => false);
    expect(await ads.prepare()).toBe(false);
    expect(calls).toEqual([]);
  });

  it('starts with the real game ID, no test ads, and loads the rewarded placement', async () => {
    const { c, calls } = client('android');
    const ads = createCapacitorRewarded(c, async () => true);
    expect(await ads.prepare()).toBe(true);
    expect(calls).toContainEqual(['initialize', '800406629', false]);
    expect(calls).toContainEqual(['prepareRewarded', 'BP_Rewarded_Android']);
    // Consent goes first, so even the first request carries the choice.
    expect(calls.findIndex((x) => (x as string[])[0] === 'setConsent')).toBeLessThan(
      calls.findIndex((x) => (x as string[])[0] === 'initialize'),
    );
  });

  it('pays out only when Unity reports the reward, then lines up the next ad', async () => {
    const watched = client('ios');
    const ads = createCapacitorRewarded(watched.c, async () => true);
    await ads.prepare();
    expect(await ads.show()).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(watched.calls.filter((x) => (x as string[])[0] === 'prepareRewarded').length).toBeGreaterThanOrEqual(2);

    const skipped = client('ios', { rewarded: false });
    const early = createCapacitorRewarded(skipped.c, async () => true);
    await early.prepare();
    expect(await early.show()).toBe(false);
  });

  it('no fill: nothing to show, and nothing is shown', async () => {
    const { c, calls } = client('android', { loaded: false });
    const ads = createCapacitorRewarded(c, async () => true);
    expect(await ads.prepare()).toBe(false);
    expect(await ads.show()).toBe(false);
    expect(calls).not.toContainEqual(['showRewarded']);
  });

  it('on iOS, personalised ads need tracking allowed as well as the switch', async () => {
    const denied = client('ios', { att: 'denied' });
    await denied.c.setPersonalized(true);
    expect(denied.calls).toContainEqual(['setConsent', false]);
    expect(denied.c.state().effectivePersonalized).toBe(false);

    const allowed = client('ios', { att: 'authorized' });
    await allowed.c.setPersonalized(true);
    expect(allowed.c.state().effectivePersonalized).toBe(true);
  });
});
