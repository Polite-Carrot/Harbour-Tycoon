import { useEffect, useRef } from 'react';
import type { GameState } from '../sim/types';
import { review } from './appReview';
import { marksOf, milestonesBetween, type MilestoneMarks } from './milestones';

/**
 * Wires the review pop-up (./review.ts) to the game:
 *  - `calm`: the harbour shows with nothing over it (App decides);
 *  - `otherCard`: something that is not ours is up (an ad, the offline report);
 *    its coming up cancels the pending ask, as in Color Match & Merge;
 *  - `onAsk`: show "Enjoying the game?" (iOS only; ./review.ts decides).
 */
export function useReview(state: GameState | null, calm: boolean, otherCard: boolean, onAsk: (games: number) => void) {
  const calmRef = useRef(calm);
  calmRef.current = calm;
  const askRef = useRef(onAsk);
  askRef.current = onAsk;
  const marks = useRef<MilestoneMarks | null>(null);

  useEffect(() => {
    review.init({ isCalm: () => calmRef.current, onAsk: (games) => askRef.current(games) });
  }, []);

  // Milestones: counted from the save, so the first look (the loaded save) counts nothing.
  useEffect(() => {
    if (!state) return;
    const next = marksOf(state);
    const prev = marks.current;
    marks.current = next;
    if (!prev) return;
    const n = milestonesBetween(prev, next);
    if (n <= 0) return;
    void (async () => {
      for (let i = 0; i < n; i++) await review.noteGameFinished();
      review.atCalm();
    })();
  }, [state]);

  useEffect(() => {
    if (otherCard) review.noteOtherCard();
  }, [otherCard]);

  useEffect(() => {
    if (calm) review.atCalm();
  }, [calm]);
}
