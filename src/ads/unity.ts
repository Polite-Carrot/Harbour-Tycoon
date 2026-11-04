import { createUnityAds, type UnityAdsClient } from '@politecarrot/capacitor-unity-ads';
import { appPlatform } from '../native/platform';
import { UNITY_ADS, UNITY_TEST_MODE } from './config';

/**
 * Unity Ads in the Capacitor apps, through the shared Polite Carrot plugin
 * (@politecarrot/capacitor-unity-ads, the same one Color Sort uses). Null on
 * the website, and on a platform with no Unity app set up in ./config.ts.
 *
 * One client per app: the native SDK is a singleton. It also owns Apple's
 * tracking prompt (src/privacy/privacy.ts asks through it).
 *
 * testMode is passed explicitly, because the plugin defaults to test ads:
 * false in every exported build (`npm run sync` exports for production).
 */
function create(): UnityAdsClient | null {
  const platform = appPlatform();
  const app = platform ? UNITY_ADS[platform] : null;
  if (!platform || !app) return null;
  return createUnityAds({
    [platform]: { gameId: app.gameId, rewarded: app.rewarded },
    testMode: UNITY_TEST_MODE,
  });
}

export const capacitorUnity: UnityAdsClient | null = create();
