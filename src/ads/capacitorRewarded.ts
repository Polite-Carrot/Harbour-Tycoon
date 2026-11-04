import type { UnityAdsClient } from '@politecarrot/capacitor-unity-ads';

/** One rewarded ad network, as rewardedAd.tsx sees it. */
export interface RewardedProvider {
  /** Start the SDK if needed and line up an ad. Resolves whether one is ready. */
  prepare(): Promise<boolean>;
  /** Play the lined-up ad. Resolves true only when the reward was earned. */
  show(): Promise<boolean>;
}

/**
 * Rewarded ads through the Capacitor Unity Ads plugin (./unity.ts).
 *
 * Nothing starts before `mayStart()` says so: the first-launch privacy
 * question has to be answered first, so even the first ad request carries
 * the player's choice. Only one load is ever in flight, and the next ad is
 * lined up as soon as one has played.
 */
export function createCapacitorRewarded(client: UnityAdsClient, mayStart: () => Promise<boolean>): RewardedProvider {
  let preparing: Promise<boolean> | null = null;

  function prepare(): Promise<boolean> {
    if (!preparing) {
      preparing = mayStart()
        // Ask native even when an ad was loaded before: it knows about expiry.
        .then((ok) => (ok ? client.prepareRewarded().then((r) => r.loaded === true) : false))
        .catch(() => false)
        .finally(() => {
          preparing = null;
        });
    }
    return preparing;
  }

  async function show(): Promise<boolean> {
    try {
      // `rewarded` is set only by Unity's reward callback: closing early earns nothing.
      return (await client.showRewarded()).rewarded === true;
    } catch {
      return false;
    } finally {
      void prepare();
    }
  }

  return { prepare, show };
}
