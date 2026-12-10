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

/**
 * Settings → Send feedback, and iOS "Not really": a message written to
 * Firestore's `feedback` collection (./feedback.ts). Nothing here is secret:
 * the keys are the public client keys from GoogleService-Info.plist and
 * google-services.json; firestore.rules is what protects the collection.
 */
export const FEEDBACK_CONFIG = {
  gameName: 'Harbour Tycoon',
  /** Written into every document, so one Firebase project could take feedback from several games. */
  gameId: 'harbour-tycoon',
  firebase: {
    projectId: 'harbour-tycoon',
    collection: 'feedback',
    // No Firebase Web app yet, so the website uses the iOS key.
    apiKeys: {
      ios: 'AIzaSyAY9xeNg8lw6yVeu88zN5GE5A5nO2ZOl9M',
      android: 'AIzaSyA-xcqw0wDwavLwAogkru1fMW542T1S6ww',
      web: 'AIzaSyAY9xeNg8lw6yVeu88zN5GE5A5nO2ZOl9M',
    },
    baseUrl: 'https://firestore.googleapis.com',
    timeoutMs: 15000,
  },
  /** firestore.rules enforces the same limit. */
  maxLength: 1000,
};

export type FeedbackConfig = typeof FEEDBACK_CONFIG;

/** Every player-facing word of the review question and the feedback form. */
export const REVIEW_COPY = {
  // iOS only: the question before Apple's review sheet. {games} = milestones reached.
  askTitle: 'Enjoying the game?',
  askLine: '{games} milestones reached. How is the harbour treating you?',
  askYes: 'Yes',
  askNo: 'Not really',
  notReallyTitle: 'What could we do better?',
  notReallyLine: 'This goes straight to us, not to the app store.',

  settingsRow: '💬 Send feedback',

  feedbackTitle: 'Send us feedback',
  feedbackLine: 'Ideas, bugs, a port that takes too long? We read every message.',
  messagePlaceholder: 'Tell us what you think…',
  submit: 'Send',
  sending: 'Sending…',
  cancel: 'Cancel',

  needMessage: 'Please write a few words first.',
  sendFailed: 'That did not send. Check your connection and try again; your message is still here.',
  offline: 'You seem to be offline. Your message is still here; try again when you are connected.',

  thanksTitle: 'Thanks!',
  thanksLine: 'Your feedback has been sent. It really helps.',
  close: 'Close',
};
