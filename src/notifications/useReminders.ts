import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { track } from '../analytics/track';
import { reminders } from './appReminders';
import type { DailyClaims } from './reminders';

export const REMINDER_BLOCKED =
  "Notifications are turned off for Harbour Tycoon. Allow them in your phone's Settings app, then switch this on.";

/**
 * Daily bonus reminders (./reminders.ts), wired to the game:
 *
 *  - rescheduled whenever the daily bonus is claimed (today's reminder drops
 *    away) and whenever the app comes back to the foreground (a new day may
 *    have started);
 *  - a tapped reminder runs `onOpenDaily`;
 *  - `askFirstRun` is the first-launch question, after Apple's tracking prompt;
 *  - `toggle` is the Settings switch. After a refusal the system will not ask
 *    again, so switching on opens the phone's settings, and coming back with
 *    notifications allowed finishes switching it on.
 */
export function useReminders(claims: DailyClaims | null, onOpenDaily: () => void) {
  const available = reminders.available();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const claimsRef = useRef(claims);
  claimsRef.current = claims;
  const openRef = useRef(onOpenDaily);
  openRef.current = onOpenDaily;
  // Set while the phone's settings are open from the switch.
  const fromSettings = useRef(false);

  const refresh = useCallback(() => setOn(reminders.state().on), []);

  useEffect(() => {
    if (!available) return;
    void reminders.ready.then(refresh);
    reminders.onOpen(() => openRef.current());
  }, [available, refresh]);

  const lastLoginDay = claims?.lastLoginDay;
  const streak = claims?.streak;
  useEffect(() => {
    if (!available || lastLoginDay === undefined || streak === undefined) return;
    void reminders.sync({ lastLoginDay, streak });
  }, [available, lastLoginDay, streak]);

  useEffect(() => {
    if (!available) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      void reminders.sync(claimsRef.current ?? undefined);
      if (!fromSettings.current) return;
      fromSettings.current = false;
      void (async () => {
        if ((await reminders.permission()) !== 'granted') return;
        const result = await reminders.enable(claimsRef.current ?? undefined);
        setBlocked(result !== 'on');
        refresh();
        if (result === 'on') track('daily_reminder', { on: true, hour: reminders.state().hour, from: 'settings' });
      })();
    });
    return () => sub.remove();
  }, [available, refresh]);

  /** First launch only: the system remembers the answer, and the Settings switch handles a change of mind. */
  const askFirstRun = useCallback(async () => {
    if (!available) return;
    await reminders.ready;
    if (reminders.state().asked) return;
    const result = await reminders.enable(claimsRef.current ?? undefined);
    refresh();
    if (result === 'on') track('daily_reminder', { on: true, hour: reminders.state().hour, from: 'first_run' });
  }, [available, refresh]);

  const toggle = useCallback(async () => {
    if (!available || busy) return;
    setBusy(true);
    try {
      if (reminders.state().on) {
        await reminders.disable();
        setBlocked(false);
        track('daily_reminder', { on: false });
      } else {
        const result = await reminders.enable(claimsRef.current ?? undefined);
        if (result === 'blocked') {
          fromSettings.current = true;
          reminders.openSettings();
        }
        setBlocked(result === 'denied' || result === 'blocked');
        if (result === 'on') track('daily_reminder', { on: true, hour: reminders.state().hour });
      }
    } finally {
      setBusy(false);
      refresh();
    }
  }, [available, busy, refresh]);

  /** The setting can change while the game is closed: say so next to the switch rather than show "on" for reminders that cannot arrive. */
  const checkPermission = useCallback(() => {
    if (!available) return;
    void reminders.permission().then((p) => setBlocked(p === 'denied'));
  }, [available]);

  return { available, on, busy, blocked, askFirstRun, toggle, checkPermission };
}

export type ReminderControls = ReturnType<typeof useReminders>;
