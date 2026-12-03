import type { GameState } from '../sim/types';

/** The counters a milestone moves on. Taken from the save, so nothing in the game has to report them. */
export interface MilestoneMarks {
  lastLoginDay: number;
  contractsDay: number;
  contractsClaimed: number;
  ports: number;
  resets: number;
  founded: number;
}

export function marksOf(state: GameState): MilestoneMarks {
  return {
    lastLoginDay: state.daily.lastLoginDay,
    contractsDay: state.daily.day,
    contractsClaimed: state.daily.contracts.filter((c) => c.claimed).length,
    ports: state.ports.length,
    resets: state.prestige.resets,
    founded: state.empire.founded,
  };
}

/**
 * How many milestones were finished between two looks at the save: the daily
 * bonus claimed, daily contracts claimed, new ports opened, the company sold,
 * an Empire founded. A new day, a sale (ports back to one) or "Reset save"
 * moves counters back, and that counts as nothing.
 */
export function milestonesBetween(prev: MilestoneMarks, next: MilestoneMarks): number {
  let n = 0;
  if (next.lastLoginDay > prev.lastLoginDay) n += 1;
  if (next.contractsDay === prev.contractsDay && next.contractsClaimed > prev.contractsClaimed) {
    n += next.contractsClaimed - prev.contractsClaimed;
  }
  const sold = next.resets > prev.resets;
  const founded = next.founded > prev.founded;
  if (!sold && !founded && next.ports > prev.ports) n += next.ports - prev.ports;
  if (sold) n += next.resets - prev.resets;
  if (founded) n += next.founded - prev.founded;
  return n;
}
