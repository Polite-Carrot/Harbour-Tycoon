import { describe, expect, it } from 'vitest';
import { createAnalytics, type FirebaseAnalyticsLike } from '../track';

function fakeFirebase() {
  const calls: unknown[] = [];
  const fb: FirebaseAnalyticsLike = {
    setEnabled: async (o) => void calls.push(['setEnabled', o.enabled]),
    setConsent: async (o) => void calls.push(['setConsent', o.type, o.status]),
    logEvent: async (o) => void calls.push(['logEvent', o.name, o.params]),
  };
  return { fb, calls };
}

describe('analytics', () => {
  it('sends nothing before the player says yes', async () => {
    const f = fakeFirebase();
    const a = createAnalytics(f.fb);
    a.event('port_bought', { ports: 2 });
    await a.setConsent({ analytics: false, ads: false });
    a.event('port_bought', { ports: 2 });
    expect(f.calls.filter((c) => (c as string[])[0] === 'logEvent')).toEqual([]);
    expect(f.calls).toContainEqual(['setEnabled', false]);
  });

  it('consent is one { type, status } call per type, with ad grants following the ads choice', async () => {
    const f = fakeFirebase();
    const a = createAnalytics(f.fb);
    await a.setConsent({ analytics: true, ads: false });
    expect(f.calls).toEqual([
      ['setEnabled', true],
      ['setConsent', 'ANALYTICS_STORAGE', 'GRANTED'],
      ['setConsent', 'AD_STORAGE', 'DENIED'],
      ['setConsent', 'AD_USER_DATA', 'DENIED'],
      ['setConsent', 'AD_PERSONALIZATION', 'DENIED'],
    ]);
    f.calls.length = 0;
    await a.setConsent({ analytics: true, ads: true });
    expect(f.calls.slice(2)).toEqual([
      ['setConsent', 'AD_STORAGE', 'GRANTED'],
      ['setConsent', 'AD_USER_DATA', 'GRANTED'],
      ['setConsent', 'AD_PERSONALIZATION', 'GRANTED'],
    ]);
  });

  it('switching usage data off stops events and denies everything', async () => {
    const f = fakeFirebase();
    const a = createAnalytics(f.fb);
    await a.setConsent({ analytics: true, ads: true });
    a.event('daily_bonus', { streak: 3 });
    await a.setConsent({ analytics: false, ads: true });
    f.calls.length = 0;
    a.event('daily_bonus', { streak: 4 });
    expect(f.calls).toEqual([]);
    expect(a.isEnabled()).toBe(false);
  });

  it('trims parameter names and values to Firebase limits', async () => {
    const f = fakeFirebase();
    const a = createAnalytics(f.fb);
    await a.setConsent({ analytics: true, ads: false });
    f.calls.length = 0;
    a.event('x', { ['k'.repeat(50)]: 'v'.repeat(150), n: 7 });
    const [, , params] = f.calls[0] as [string, string, Record<string, unknown>];
    expect(Object.keys(params).map((k) => k.length)).toEqual([40, 1]);
    expect((params['k'.repeat(40)] as string).length).toBe(100);
    expect(params.n).toBe(7);
  });

  it('the website has no analytics and every call is harmless', async () => {
    const a = createAnalytics(null);
    expect(a.available).toBe(false);
    await a.setConsent({ analytics: true, ads: true });
    expect(() => a.event('anything')).not.toThrow();
  });
});
