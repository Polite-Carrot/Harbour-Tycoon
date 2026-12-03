import AsyncStorage from '@react-native-async-storage/async-storage';
import { InAppReview } from '@capacitor-community/in-app-review';
import { lastAdFinishedAt } from '../ads/rewardedAd';
import { track } from '../analytics/track';
import { appPlatform } from '../native/platform';
import { createReview } from './review';

/** The game's review pop-up (./review.ts): the in-app-review plugin in the apps, nothing on the website. */
export const review = createReview({
  platform: appPlatform,
  plugin: () => (appPlatform() ? InAppReview : null),
  storage: AsyncStorage,
  lastAdAt: lastAdFinishedAt,
  track,
});
