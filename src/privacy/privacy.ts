import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type * as TrackingTransparency from 'expo-tracking-transparency';
import { capacitorUnity } from '../ads/unity';
import { analytics } from '../analytics/track';
import { appPlatform } from '../native/platform';

/**
 * The player's privacy choices, the same set-up as Color Sort's:
 *
 *  - On first launch a "Before you start" screen (ui/PrivacyModal.tsx) links
 *    the privacy policy and, in the apps, has one switch: "Send usage data",
 *    off unless the player turns it on. Continue brings up Apple's App
 *    Tracking Transparency prompt on iOS; allowing it turns personalised ads
 *    on.
 *  - Settings -> Privacy & Data has the same usage data switch and a
 *    Personalised ads switch.
 *  - Unity is only told consent is granted when that switch is on AND, on
 *    iOS, tracking is allowed. Off (the default), ads still play, just
 *    generic ones.
 *  - Firebase Analytics sends nothing until usage data is switched on, and
 *    its ad-related Consent Mode grants follow the effective ads consent.
 *
 * Consent flows one way: the saved choices -> applyConsent() -> Unity and
 * Firebase. Kept apart from the game save, so resetting the game never
 * re-asks.
 *
 * Apple's tracking prompt comes from expo-tracking-transparency in the Expo
 * build, and from the Unity Ads plugin in the Capacitor app.
 */

export const PRIVACY_POLICY_URL = 'https://politecarrot.com/privacy';

export type AttStatus = 'authorized' | 'denied' | 'notDetermined';

export interface PrivacyPrefs {
  /** The first-launch screen has been answered. */
  answered: boolean;
  personalizedAds: boolean;
  /** "Send usage data" (the apps only). Off unless the player turns it on. */
  analytics: boolean;
}

const KEY = 'harbour-tycoon/privacy/v1';
let prefs: PrivacyPrefs = { answered: false, personalizedAds: false, analytics: false };
let att: AttStatus = 'notDetermined';
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

const isIos = Platform.OS === 'ios';
// Loaded on iOS only: the package has no web version and throws on import there.
const tracking: typeof TrackingTransparency | null = isIos ? require('expo-tracking-transparency') : null;
/** The Capacitor iOS app, where the Unity Ads plugin asks about tracking. */
const capacitorAtt = appPlatform() === 'ios' ? capacitorUnity : null;
const asksTracking = isIos || capacitorAtt !== null;

function toAtt(status: string): AttStatus {
  return status === 'granted' ? 'authorized' : status === 'denied' ? 'denied' : 'notDetermined';
}

/** The Unity plugin reports Apple's own names: authorized, denied, restricted, notDetermined. */
function fromCapacitor(status: string | null): AttStatus {
  return status === 'authorized' ? 'authorized' : status === 'denied' || status === 'restricted' ? 'denied' : 'notDetermined';
}

/** The tracking answer without prompting (it is read as Unity starts). */
async function readCapacitorAtt(): Promise<AttStatus> {
  if (!capacitorAtt) return 'notDetermined';
  await capacitorAtt.init();
  return fromCapacitor(capacitorAtt.state().attStatus);
}

/** Read the saved choices (and, on iOS, the current tracking answer). Safe to call repeatedly. */
export function loadPrivacy(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) {
          const p = JSON.parse(raw) as Partial<PrivacyPrefs>;
          prefs = {
            answered: p.answered === true,
            personalizedAds: p.personalizedAds === true,
            analytics: p.analytics === true,
          };
        }
      } catch {
        // Defaults: not answered, not personalised, no usage data.
      }
      if (tracking) {
        try {
          att = toAtt((await tracking.getTrackingPermissionsAsync()).status);
        } catch {
          // Leave it undetermined.
        }
      }
      applyConsent();
      // Nothing starts Unity before the first-launch question is answered.
      // Afterwards, read the tracking answer in the background: it may have
      // been changed in iOS Settings since the last launch.
      if (capacitorAtt && prefs.answered) {
        void readCapacitorAtt()
          .then((status) => {
            att = status;
            applyConsent();
            notify();
          })
          .catch(() => undefined);
      }
      notify();
    })();
  }
  return loaded;
}

/**
 * Push the saved choices to Unity and Firebase. Unity applies consent
 * asynchronously (re-reading the tracking answer on iOS), so Firebase is
 * synced again once it settles, from the latest choices.
 */
function applyConsent(): void {
  const syncAnalytics = () =>
    void analytics.setConsent({
      analytics: prefs.answered && prefs.analytics,
      ads: prefs.personalizedAds && (capacitorUnity ? capacitorUnity.state().effectivePersonalized : consentGranted()),
    });
  syncAnalytics();
  if (capacitorUnity && prefs.answered) {
    capacitorUnity.setPersonalized(prefs.personalizedAds).then(syncAnalytics, syncAnalytics);
  }
}

function save() {
  void AsyncStorage.setItem(KEY, JSON.stringify(prefs)).catch(() => undefined);
  applyConsent();
  notify();
}

/** What Unity is told: personalised ads on, and tracking allowed where the platform asks. */
export function consentGranted(): boolean {
  return prefs.personalizedAds && (!asksTracking || att === 'authorized');
}

/** The first-launch screen has been answered (Unity starts only after). */
export function privacyAnswered(): boolean {
  return prefs.answered;
}

/**
 * Apple's tracking prompt. iOS shows it at most once per install; after that
 * this just reports the answer. Android and the web have no such prompt.
 */
export async function requestTracking(): Promise<AttStatus> {
  if (tracking) {
    try {
      att = toAtt((await tracking.requestTrackingPermissionsAsync()).status);
    } catch {
      // Keep whatever we had.
    }
  } else if (capacitorAtt) {
    try {
      att = fromCapacitor(await capacitorAtt.requestTracking());
    } catch {
      // Keep whatever we had.
    }
  } else {
    return 'authorized';
  }
  notify();
  return att;
}

/**
 * The first-launch Continue: save the usage data choice, ask about tracking,
 * and turn personalised ads on if it was allowed. Resolves once the tracking
 * prompt has been answered, so the next system prompt can follow it.
 */
export async function answerFirstLaunch(choice: { analytics?: boolean } = {}): Promise<void> {
  prefs = { ...prefs, answered: true, analytics: choice.analytics === true && analytics.available };
  save();
  const status = await requestTracking();
  prefs = { ...prefs, personalizedAds: asksTracking && status === 'authorized' };
  save();
}

/** The Privacy & Data usage data switch. */
export function setUsageData(on: boolean): void {
  prefs = { ...prefs, answered: true, analytics: on };
  save();
}

/** The Privacy & Data switch. Turning it on asks about tracking if iOS never has. */
export async function setPersonalizedAds(on: boolean): Promise<void> {
  prefs = { ...prefs, answered: true, personalizedAds: on };
  save();
  if (on && asksTracking && att === 'notDetermined') {
    await requestTracking();
    applyConsent();
  }
}

/** Run `fn` whenever a choice changes. Returns the unsubscribe. */
export function onPrivacyChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export interface PrivacyView extends PrivacyPrefs {
  ready: boolean;
  att: AttStatus;
  /** iOS asks about tracking; other platforms don't. */
  asksTracking: boolean;
  /** The apps can send usage data; the website never does. */
  asksUsageData: boolean;
}

export function usePrivacy(): PrivacyView {
  const read = (ready: boolean): PrivacyView => ({
    ...prefs,
    ready,
    att,
    asksTracking,
    asksUsageData: analytics.available,
  });
  const [view, setView] = useState<PrivacyView>(() => read(false));
  useEffect(() => {
    let alive = true;
    const off = onPrivacyChange(() => alive && setView(read(true)));
    void loadPrivacy().then(() => alive && setView(read(true)));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return view;
}
