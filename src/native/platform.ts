import { Capacitor } from '@capacitor/core';

export type AppPlatform = 'ios' | 'android';

/**
 * Which phone the Capacitor app is running on, or null on the website (and in
 * Expo Go, which has no Capacitor shell).
 *
 * The iOS and Android apps are the same web build as the website, wrapped by
 * Capacitor; its native bridge is what makes Unity Ads, reminders and
 * analytics available there.
 */
export function appPlatform(): AppPlatform | null {
  try {
    if (!Capacitor.isNativePlatform()) return null;
    const platform = Capacitor.getPlatform();
    return platform === 'ios' || platform === 'android' ? platform : null;
  } catch {
    return null;
  }
}
