/**
 * When the stores' own review pop-up may be asked for (./review.ts). Every
 * number lives here.
 */
export const REVIEW_CONFIG = {
  /*
   * Milestones finished, all kinds together: claiming the daily bonus or a
   * daily contract, opening a new port, selling the company, founding an
   * Empire. An idle game has no levels, so these are its "finished games".
   * 25 = it may ask after the 25th, and after any later one.
   */
  minGamesFinished: 25,
  /** Launches of the app, this one included. 2 = never on the first. */
  minLaunches: 2,
  /*
   * At most once in this many days. Apple adds its own limit (3 times in
   * 365 days) and Google an unpublished quota; neither says whether the
   * pop-up showed, so all the game remembers is when it last asked.
   */
  minDaysBetween: 30,
  /** Never within this many seconds of an ad finishing (this game's ads are all rewarded). */
  minSecondsAfterAd: 90,
  /** Once the harbour is calm again, wait this long and check it still is before asking. */
  calmDelayMs: 800,
  /*
   * Testing only: ask at the first calm moment of every launch, ignoring the
   * numbers above, so a build run from Xcode or Android Studio shows the
   * sheet. Never ship with this true.
   */
  debugForce: false,
};

export type ReviewConfig = typeof REVIEW_CONFIG;
