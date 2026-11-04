import { registerPlugin } from '@capacitor/core';
import { appPlatform } from '../native/platform';

/**
 * Optional, consented analytics: Firebase Analytics in the iOS and Android
 * apps, through @capacitor-firebase/analytics (the Harbour Tycoon Firebase
 * project, configured by GoogleService-Info.plist and google-services.json).
 * Nothing on the website.
 *
 * Nothing is sent until the player switches "Send usage data" on. Collection
 * starts off natively (Info.plist / AndroidManifest.xml), and every Consent
 * Mode v2 grant stays DENIED until then. Every call is safe at any time:
 * analytics must never cost anybody their game.
 */

export type EventParams = Record<string, string | number | boolean>;

type ConsentType = 'ANALYTICS_STORAGE' | 'AD_STORAGE' | 'AD_USER_DATA' | 'AD_PERSONALIZATION';

/** The parts of the Firebase Analytics plugin this uses. */
export interface FirebaseAnalyticsLike {
  setEnabled(options: { enabled: boolean }): Promise<void>;
  setConsent(options: { type: ConsentType; status: 'GRANTED' | 'DENIED' }): Promise<void>;
  logEvent(options: { name: string; params?: EventParams }): Promise<void>;
}

export interface AnalyticsConsent {
  /** "Send usage data" is on. */
  analytics: boolean;
  /** Personalised ads are on AND effective (on iOS that needs tracking allowed too). */
  ads: boolean;
}

export function createAnalytics(fb: FirebaseAnalyticsLike | null) {
  let enabled = false;
  let queue: Promise<void> = Promise.resolve();

  /** Turn collection on or off to match the player's choices. Calls queue rather than overlap. */
  function setConsent(choice: AnalyticsConsent): Promise<void> {
    if (!fb) return Promise.resolve();
    const plugin = fb;
    queue = queue.then(async () => {
      try {
        const on = choice.analytics;
        const ads = on && choice.ads ? 'GRANTED' : 'DENIED';
        // Stop sending first when turning off, start last when turning on.
        if (!on) enabled = false;
        await plugin.setEnabled({ enabled: on });
        // @capacitor-firebase/analytics 8 takes one { type, status } per call:
        // an array silently does nothing.
        await plugin.setConsent({ type: 'ANALYTICS_STORAGE', status: on ? 'GRANTED' : 'DENIED' });
        await plugin.setConsent({ type: 'AD_STORAGE', status: ads });
        await plugin.setConsent({ type: 'AD_USER_DATA', status: ads });
        await plugin.setConsent({ type: 'AD_PERSONALIZATION', status: ads });
        enabled = on;
      } catch (e) {
        console.warn('Analytics: consent update failed', e instanceof Error ? e.message : e);
      }
    });
    return queue;
  }

  function event(name: string, params?: EventParams): void {
    if (!fb || !enabled) return;
    // Firebase limits parameter names to 40 characters and values to 100.
    const safe: EventParams = {};
    for (const [key, value] of Object.entries(params ?? {})) {
      safe[key.slice(0, 40)] = typeof value === 'string' ? value.slice(0, 100) : value;
    }
    fb.logEvent({ name, params: safe }).catch(() => undefined);
  }

  return { available: fb !== null, setConsent, event, isEnabled: () => enabled };
}

export const analytics = createAnalytics(
  appPlatform() ? registerPlugin<FirebaseAnalyticsLike>('FirebaseAnalytics') : null,
);

/**
 * Record an event. One line at every call site, and it can never throw:
 * nothing is sent before consent, or on the website.
 */
export function track(name: string, params?: EventParams): void {
  try {
    analytics.event(name, params);
  } catch {
    // Analytics must never break play.
  }
}
