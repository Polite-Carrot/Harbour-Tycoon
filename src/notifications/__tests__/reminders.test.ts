import { describe, expect, it } from 'vitest';
import { dayIndex } from '../../sim/daily';
import {
  DAYS_AHEAD,
  FIRST_ID,
  PREF_KEY,
  createReminders,
  planReminders,
  type NotificationsLike,
  type ReminderNotification,
} from '../reminders';
import type { AppPlatform } from '../../native/platform';

const localDay = (d: Date) => dayIndex(d.getTime(), d.getTimezoneOffset());

/** 10am local time, so every reminder this week is still ahead. */
const MORNING = new Date(2026, 10, 3, 10, 0, 0);
const TODAY = localDay(MORNING);

function fakePlugin(display: 'granted' | 'denied' | 'prompt', answer: 'granted' | 'denied' = 'granted') {
  const calls: string[] = [];
  const scheduled: ReminderNotification[][] = [];
  const cancelled: number[][] = [];
  let listener: ((a: { notification?: { extra?: { kind?: string; day?: number } } }) => void) | null = null;
  let state = display;
  const plugin: NotificationsLike = {
    checkPermissions: async () => ({ display: state }),
    requestPermissions: async () => {
      calls.push('request');
      state = answer;
      return { display: state };
    },
    schedule: async ({ notifications }) => {
      calls.push('schedule');
      scheduled.push(notifications);
    },
    cancel: async ({ notifications }) => {
      cancelled.push(notifications.map((n) => n.id));
    },
    createChannel: async () => {
      calls.push('channel');
    },
    addListener: async (_event, fn) => {
      listener = fn;
    },
  };
  return { plugin, calls, scheduled, cancelled, tap: (extra: object) => listener?.({ notification: { extra } }) };
}

function setup(opts: { platform?: AppPlatform | null; display?: 'granted' | 'denied' | 'prompt'; answer?: 'granted' | 'denied'; saved?: object } = {}) {
  const fake = fakePlugin(opts.display ?? 'prompt', opts.answer);
  const store = new Map<string, string>(opts.saved ? [[PREF_KEY, JSON.stringify(opts.saved)]] : []);
  const opened: string[] = [];
  const platform = opts.platform === undefined ? 'ios' : opts.platform;
  const reminders = createReminders({
    platform: () => platform,
    notifications: () => (platform ? fake.plugin : null),
    notificationSettings: () => ({ open: async () => void opened.push('android-settings') }),
    storage: {
      getItem: async (k) => store.get(k) ?? null,
      setItem: async (k, v) => void store.set(k, v),
    },
    openAppSettings: () => opened.push('app-settings:'),
    now: () => MORNING,
  });
  return { ...fake, reminders, store, opened };
}

const unclaimed = { lastLoginDay: TODAY - 1, streak: 4 };

describe('daily bonus reminders', () => {
  it('nothing is asked or scheduled until the player says yes', async () => {
    const f = setup();
    await f.reminders.sync(unclaimed);
    expect(f.calls).toEqual([]);
    expect(f.scheduled).toEqual([]);
    expect(f.reminders.state()).toMatchObject({ on: false, asked: false });
  });

  it('yes asks the system once and schedules the next week at 6pm, inexact', async () => {
    const f = setup();
    expect(await f.reminders.enable(unclaimed)).toBe('on');
    expect(f.calls.filter((c) => c === 'request')).toHaveLength(1);
    const list = f.scheduled.at(-1)!;
    expect(list).toHaveLength(DAYS_AHEAD);
    expect(list.map((n) => n.id)).toEqual(Array.from({ length: DAYS_AHEAD }, (_, i) => FIRST_ID + i));
    for (const n of list) {
      expect(n.schedule.at.getHours()).toBe(18);
      expect(n.schedule.at.getMinutes()).toBe(0);
      expect(n.isExactNotification).toBe(false);
      expect(n.smallIcon).toBe('ic_stat_daily');
      expect(n.channelId).toBe('daily');
      expect(n.extra.kind).toBe('daily');
    }
    expect(JSON.parse(f.store.get(PREF_KEY)!)).toMatchObject({ on: true, asked: true, hour: 18 });
  });

  it('no reminder today once today\u2019s bonus is claimed', () => {
    const list = planReminders({ lastLoginDay: TODAY, streak: 5 }, 18, MORNING);
    expect(list).toHaveLength(DAYS_AHEAD - 1);
    expect(list[0].extra.day).toBe(TODAY + 1);
    expect(list[0].id).toBe(FIRST_ID + 1);
  });

  it('no reminder for a time already past today', () => {
    const evening = new Date(2026, 10, 3, 19, 0, 0);
    const list = planReminders(unclaimed, 18, evening);
    expect(list[0].extra.day).toBe(localDay(evening) + 1);
  });

  it('the streak is quoted only on the next reminder, where it is still true', () => {
    const unclaimedList = planReminders(unclaimed, 18, MORNING);
    expect(unclaimedList[0].body).toContain('Keep your 4-day streak alive');
    expect(unclaimedList.slice(1).every((n) => !n.body.includes('streak'))).toBe(true);

    const claimedList = planReminders({ lastLoginDay: TODAY, streak: 5 }, 18, MORNING);
    expect(claimedList[0].body).toContain('Keep your 5-day streak alive');
    expect(claimedList.slice(1).every((n) => !n.body.includes('streak'))).toBe(true);
  });

  it('a broken or one-day streak is not quoted', () => {
    expect(planReminders({ lastLoginDay: TODAY - 3, streak: 9 }, 18, MORNING)[0].body).not.toContain('streak');
    expect(planReminders({ lastLoginDay: TODAY - 1, streak: 1 }, 18, MORNING)[0].body).not.toContain('streak');
  });

  it('declining at the system prompt leaves reminders off and schedules nothing', async () => {
    const f = setup({ answer: 'denied' });
    expect(await f.reminders.enable(unclaimed)).toBe('denied');
    expect(f.reminders.state()).toMatchObject({ on: false, asked: true });
    expect(f.scheduled).toEqual([]);
  });

  it('refused earlier: no prompt can appear, so it reports blocked and settings open', async () => {
    const f = setup({ display: 'denied' });
    expect(await f.reminders.enable(unclaimed)).toBe('blocked');
    expect(f.calls).not.toContain('request');
    f.reminders.openSettings();
    expect(f.opened).toEqual(['app-settings:']);

    const a = setup({ platform: 'android', display: 'denied' });
    a.reminders.openSettings();
    await Promise.resolve();
    expect(a.opened).toEqual(['android-settings']);
  });

  it('turning it off cancels everything', async () => {
    const f = setup({ display: 'granted', saved: { on: true, asked: true, hour: 18 } });
    await f.reminders.disable();
    expect(f.reminders.state()).toMatchObject({ on: false, asked: true });
    expect(f.cancelled.at(-1)).toEqual(Array.from({ length: DAYS_AHEAD }, (_, i) => FIRST_ID + i));
    expect(f.scheduled).toEqual([]);
  });

  it('a saved yes reschedules on sync, and a permission revoked in Settings schedules nothing', async () => {
    const yes = setup({ display: 'granted', saved: { on: true, asked: true, hour: 18 } });
    await yes.reminders.sync(unclaimed);
    expect(yes.scheduled).toHaveLength(1);

    const revoked = setup({ display: 'denied', saved: { on: true, asked: true, hour: 18 } });
    await revoked.reminders.sync(unclaimed);
    expect(revoked.scheduled).toEqual([]);
  });

  it('Android gets its channel before the first schedule', async () => {
    const f = setup({ platform: 'android' });
    await f.reminders.enable(unclaimed);
    expect(f.calls.indexOf('channel')).toBeGreaterThan(-1);
    expect(f.calls.indexOf('channel')).toBeLessThan(f.calls.indexOf('schedule'));
    const ios = setup();
    await ios.reminders.enable(unclaimed);
    expect(ios.calls).not.toContain('channel');
  });

  it('tapping a reminder reaches the game; other notifications do not', async () => {
    const f = setup();
    const opened: (number | undefined)[] = [];
    f.reminders.onOpen((day) => opened.push(day));
    await Promise.resolve();
    f.tap({ kind: 'daily', day: TODAY + 1 });
    f.tap({ kind: 'something-else' });
    expect(opened).toEqual([TODAY + 1]);
  });

  it('website: nothing to schedule, and enabling is unavailable', async () => {
    const f = setup({ platform: null });
    expect(f.reminders.available()).toBe(false);
    expect(await f.reminders.enable(unclaimed)).toBe('unavailable');
    expect(await f.reminders.permission()).toBe('unavailable');
    await f.reminders.sync(unclaimed);
    expect(f.calls).toEqual([]);
  });
});
