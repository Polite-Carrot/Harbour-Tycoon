import { dayIndex } from '../sim/daily';
import type { AppPlatform } from '../native/platform';

/**
 * Daily bonus reminders, as LOCAL notifications (@capacitor/local-notifications),
 * the same design as Color Sort's daily puzzle reminders.
 *
 * The daily bonus is worked out on the phone from the date, so the phone can
 * schedule its own reminder: no push server, no Firebase Cloud Messaging, no
 * APNs keys, and nothing leaves the device.
 *
 * Not one repeating alarm, because a repeating alarm cannot skip a day.
 * Instead the next DAYS_AHEAD days are scheduled one by one, and every time
 * the game opens, comes back to the foreground or the bonus is claimed, all of
 * them are cancelled and rescheduled from scratch. So:
 *   - today's reminder is dropped as soon as today's bonus is claimed;
 *   - the wording can mention the streak, and is always true when it fires;
 *   - someone who stops playing hears from us for a week and then not again.
 *
 * Permission is asked once, on first launch, right after Apple's tracking
 * prompt (App.tsx). iOS shows that prompt once per install and Android at
 * most twice, so after a refusal, switching reminders on in Settings opens
 * the phone's notification settings instead.
 *
 * This file is the logic, with the phone passed in so it can be tested;
 * ./appReminders.ts connects it to Capacitor.
 */

export const PREF_KEY = 'harbour-tycoon/reminders/v1';
export const CHANNEL = 'daily';
/** Notification ids FIRST_ID .. FIRST_ID + DAYS_AHEAD - 1 belong to this module. */
export const FIRST_ID = 7100;
export const DAYS_AHEAD = 7;
export const DEFAULT_HOUR = 18;

/** The bits of the save that decide what to say: see src/sim/daily.ts. */
export interface DailyClaims {
  /** Local day number of the last daily bonus claimed. */
  lastLoginDay: number;
  /** Days in a row claimed, up to lastLoginDay. */
  streak: number;
}

export interface ReminderNotification {
  id: number;
  title: string;
  body: string;
  schedule: { at: Date; allowWhileIdle: boolean };
  isExactNotification: boolean;
  channelId: string;
  smallIcon: string;
  iconColor: string;
  extra: { kind: 'daily'; day: number };
}

export type Permission = 'granted' | 'denied' | 'prompt' | 'unavailable';
export type EnableResult = 'on' | 'denied' | 'blocked' | 'unavailable';

/** The parts of @capacitor/local-notifications this uses. */
export interface NotificationsLike {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  schedule(options: { notifications: ReminderNotification[] }): Promise<unknown>;
  cancel(options: { notifications: { id: number }[] }): Promise<void>;
  createChannel(channel: { id: string; name: string; description: string; importance: number }): Promise<void>;
  addListener(
    event: 'localNotificationActionPerformed',
    listener: (action: { notification?: { extra?: { kind?: string; day?: number } } }) => void,
  ): Promise<unknown>;
}

export interface ReminderPrefs {
  /** True once the player said yes; false if they turned it off. */
  on: boolean;
  /** The permission question has been asked (first launch, or the Settings switch). */
  asked: boolean;
  /** 0-23, local time. */
  hour: number;
}

const localDay = (d: Date) => dayIndex(d.getTime(), d.getTimezoneOffset());

/**
 * The notifications to schedule, given the claims so far. Pure, so it can be
 * tested without a phone.
 */
export function planReminders(claims: DailyClaims, hour = DEFAULT_HOUR, now = new Date()): ReminderNotification[] {
  const today = localDay(now);
  const claimedToday = claims.lastLoginDay === today;
  // The streak still alive when the next reminder fires.
  const streak = claims.lastLoginDay >= today - 1 ? claims.streak : 0;
  const out: ReminderNotification[] = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    if (i === 0 && claimedToday) continue;
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, 0, 0, 0);
    if (at <= now) continue;
    // The streak can only be quoted on the next reminder to fire: by the one
    // after, the player may have missed a day in between.
    const next = claimedToday ? i === 1 : i === 0;
    out.push({
      id: FIRST_ID + i,
      title: 'Daily bonus',
      body:
        next && streak >= 2
          ? `Your daily bonus is ready. Keep your ${streak}-day streak alive! \u{1F525}`
          : 'Your daily bonus is ready, and there are new contracts at the harbour.',
      schedule: { at, allowWhileIdle: true },
      // Inexact: a reminder a few minutes late is fine, and asking for exact
      // alarms sends Android 12+ players to a system settings page.
      isExactNotification: false,
      channelId: CHANNEL,
      smallIcon: 'ic_stat_daily',
      iconColor: '#1A88E8',
      extra: { kind: 'daily', day: localDay(at) },
    });
  }
  return out;
}

export interface ReminderDeps {
  platform: () => AppPlatform | null;
  notifications: () => NotificationsLike | null;
  /** Android's app notification settings page (NotificationSettingsPlugin.java). */
  notificationSettings: () => { open(): Promise<void> } | null;
  storage: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
  /** iOS: open this app's page in Settings. */
  openAppSettings: () => void;
  now?: () => Date;
}

export function createReminders(deps: ReminderDeps) {
  const prefs: ReminderPrefs = { on: false, asked: false, hour: DEFAULT_HOUR };
  let lastClaims: DailyClaims = { lastLoginDay: -1, streak: 0 };
  let channelMade = false;
  let listening = false;
  let openHandler: ((day: number | undefined) => void) | null = null;

  const ready: Promise<void> = (async () => {
    try {
      const raw = await deps.storage.getItem(PREF_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as Partial<ReminderPrefs>;
      prefs.on = v.on === true;
      prefs.asked = v.asked === true;
      if (typeof v.hour === 'number' && v.hour >= 0 && v.hour <= 23) prefs.hour = v.hour;
    } catch {
      // Defaults: off, never asked.
    }
  })();

  function save() {
    void deps.storage.setItem(PREF_KEY, JSON.stringify(prefs)).catch(() => undefined);
  }

  const available = () => deps.platform() !== null && deps.notifications() !== null;

  async function permission(): Promise<Permission> {
    const ln = available() ? deps.notifications() : null;
    if (!ln) return 'unavailable';
    try {
      const r = await ln.checkPermissions();
      if (r.display === 'granted') return 'granted';
      if (r.display === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unavailable';
    }
  }

  async function ensureChannel(ln: NotificationsLike) {
    if (channelMade || deps.platform() !== 'android') return;
    try {
      await ln.createChannel({
        id: CHANNEL,
        name: 'Daily bonus',
        description: 'A reminder when your daily bonus is ready',
        importance: 3,
      });
      channelMade = true;
    } catch (e) {
      console.warn('Reminders: channel failed:', e instanceof Error ? e.message : e);
    }
  }

  async function cancelAll(ln: NotificationsLike) {
    const notifications = Array.from({ length: DAYS_AHEAD }, (_, i) => ({ id: FIRST_ID + i }));
    try {
      await ln.cancel({ notifications });
    } catch {
      // Nothing was scheduled.
    }
  }

  let syncing: Promise<void> = Promise.resolve();
  /** Cancel and reschedule from the latest claims. Safe to call often: calls queue rather than overlap. */
  function sync(claims?: DailyClaims): Promise<void> {
    if (claims) lastClaims = claims;
    syncing = syncing
      .then(async () => {
        await ready;
        const ln = available() ? deps.notifications() : null;
        if (!ln) return;
        await cancelAll(ln);
        if (!prefs.on || (await permission()) !== 'granted') return;
        await ensureChannel(ln);
        const list = planReminders(lastClaims, prefs.hour, deps.now?.() ?? new Date());
        if (!list.length) return;
        try {
          await ln.schedule({ notifications: list });
        } catch (e) {
          console.warn('Reminders: schedule failed:', e instanceof Error ? e.message : e);
        }
      })
      .catch(() => undefined);
    return syncing;
  }

  /**
   * Turn reminders on, asking for permission if the system still can.
   * 'denied': refused the prompt just shown. 'blocked': refused before, so no
   * prompt can appear (call openSettings). 'unavailable': the website.
   */
  async function enable(claims?: DailyClaims): Promise<EnableResult> {
    await ready;
    const ln = available() ? deps.notifications() : null;
    if (!ln) return 'unavailable';
    prefs.asked = true;
    let p = await permission();
    const prompted = p === 'prompt';
    if (prompted) {
      try {
        p = (await ln.requestPermissions()).display === 'granted' ? 'granted' : 'denied';
      } catch {
        p = 'denied';
      }
    }
    prefs.on = p === 'granted';
    save();
    await sync(claims);
    if (prefs.on) return 'on';
    return !prompted && p === 'denied' ? 'blocked' : 'denied';
  }

  async function disable(): Promise<void> {
    await ready;
    prefs.on = false;
    prefs.asked = true;
    save();
    await sync();
  }

  /** After a refusal the system stops asking, so its settings page is the only way left. */
  function openSettings(): void {
    const platform = deps.platform();
    if (platform === 'ios') {
      deps.openAppSettings();
      return;
    }
    if (platform !== 'android') return;
    deps
      .notificationSettings()
      ?.open()
      .catch((e: unknown) => console.warn('Reminders: could not open settings:', e instanceof Error ? e.message : e));
  }

  /** fn runs when the player taps a reminder. Taps that cold-start the app are held until this is attached. */
  function onOpen(fn: (day: number | undefined) => void): void {
    openHandler = fn;
    const ln = available() ? deps.notifications() : null;
    if (!ln || listening) return;
    listening = true;
    ln.addListener('localNotificationActionPerformed', (action) => {
      const extra = action?.notification?.extra;
      if (extra?.kind === 'daily') openHandler?.(extra.day);
    }).catch(() => undefined);
  }

  return {
    ready,
    available,
    state: (): ReminderPrefs => ({ ...prefs }),
    permission,
    enable,
    disable,
    openSettings,
    sync,
    onOpen,
  };
}

export type Reminders = ReturnType<typeof createReminders>;
