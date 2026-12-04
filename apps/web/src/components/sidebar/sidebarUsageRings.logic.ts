import {
  displayLimitWindows,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";

import { hasElapsed } from "../usage/newThreadUsage.logic";

// The outer ring is the shortest window (the session), the inner one the next (usually weekly).
const MAX_RINGS = 2;

export interface UsageRing {
  readonly id: string;
  readonly label: string;
  readonly remainingPercent: number;
  /** When the next reset restores some of the window, or null when none is scheduled. */
  readonly refillsAt: number | null;
}

export interface UsageRingGauge {
  readonly driver: LimitPool["driver"];
  readonly accountCount: number;
  readonly rings: readonly UsageRing[];
}

function toRing(window: LimitPoolWindow): UsageRing {
  const refill = window.resets.find((reset) => reset.restoresPercent > 0);
  return {
    id: window.id,
    label: window.label,
    remainingPercent: window.remainingPercent,
    refillsAt: refill?.at ?? null,
  };
}

/** One gauge per agent with a live limit reading, holding its first two windows as rings. */
export function usageRingGauges(
  pools: readonly LimitPool[],
  now: number,
): readonly UsageRingGauge[] {
  return pools.flatMap((pool) => {
    const rings = displayLimitWindows(pool)
      .filter((window) => !hasElapsed(window, now))
      .slice(0, MAX_RINGS)
      .map(toRing);
    if (rings.length === 0) return [];
    return [{ driver: pool.driver, accountCount: pool.accounts.length, rings }];
  });
}
