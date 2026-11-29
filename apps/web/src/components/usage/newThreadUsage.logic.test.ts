import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import type { DailyTotals } from "@t3tools/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import {
  buildActivityGrid,
  providerActivity,
  showsActivityCard,
  tightestLimitWindow,
} from "./newThreadUsage.logic";

function daysFrom(start: string, count: number): string[] {
  const first = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) =>
    new Date(first + index * 86_400_000).toISOString().slice(0, 10),
  );
}

function totals(entries: Record<string, number>): DailyTotals[] {
  return Object.entries(entries).map(([day, totalTokens]) => ({
    day,
    costUsd: 0,
    totalTokens,
    byProvider: new Map(),
  }));
}

describe("buildActivityGrid", () => {
  it("aligns days to Sunday-first weeks and pads both ends", () => {
    // 2026-11-04 is a Wednesday; ten days end on Friday 2026-11-13.
    const grid = buildActivityGrid(daysFrom("2026-11-04", 10), []);

    expect(grid.weeks).toHaveLength(2);
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true);
    expect(grid.weeks[0]?.map((cell) => cell.inWindow)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
    expect(grid.weeks[0]?.[0]?.day).toBe("2026-11-01");
    expect(grid.weeks[0]?.[3]?.day).toBe("2026-11-04");
    expect(grid.weeks[1]?.[5]?.day).toBe("2026-11-13");
    expect(grid.weeks[1]?.[6]).toMatchObject({ day: "2026-11-14", inWindow: false });
  });

  it("ranks active days by quartile and leaves idle days at zero", () => {
    const days = daysFrom("2026-11-01", 5);
    const grid = buildActivityGrid(
      days,
      totals({ "2026-11-01": 10, "2026-11-02": 20, "2026-11-03": 30, "2026-11-04": 4_000 }),
    );

    expect(grid.weeks[0]?.map((cell) => cell.level)).toEqual([1, 2, 3, 4, 0, 0, 0]);
    expect(grid.totalTokens).toBe(4_060);
  });

  it("drops a month label that would crowd the next one", () => {
    // Starts on Sunday 2026-08-30: the first week belongs to August, September follows a week later.
    const grid = buildActivityGrid(daysFrom("2026-08-30", 49), []);

    expect(grid.monthLabels.map((label) => label.day.slice(0, 7))).toEqual(["2026-09", "2026-10"]);
  });
});

const antigravity = ProviderDriverKind.make("antigravity");
const now = Date.parse("2026-11-29T10:00:00.000Z");

function presentationsWith(providers: ReadonlyArray<Partial<ServerProvider>>): LimitPresentations {
  return new Map([
    [
      EnvironmentId.make("environment-1"),
      {
        entry: { target: { label: "This Mac" } },
        serverConfig: {
          providers: providers.map(
            (provider) =>
              ({
                instanceId: ProviderInstanceId.make("antigravity"),
                driver: antigravity,
                enabled: true,
                installed: true,
                status: "ready",
                auth: { status: "authenticated", label: "Google account" },
                ...provider,
              }) as ServerProvider,
          ),
        },
      },
    ],
  ]);
}

function quotaWindow(resetsAt: string): ServerProviderUsageWindow {
  return {
    id: "quota:gemini-pro-agent",
    kind: "other",
    label: "Gemini 3.1 Pro (High)",
    modelIds: ["gemini-pro-agent"],
    usedPercent: 100,
    resetsAt,
  };
}

function poolsOf(presentations: LimitPresentations) {
  return collectLimitPools(collectLimitAccounts(presentations), now);
}

describe("tightestLimitWindow", () => {
  it("shows a spent window until its reset, then nothing until a new reading", () => {
    const [pool] = poolsOf(
      presentationsWith([
        {
          usageLimits: {
            checkedAt: "2026-11-29T09:00:00.000Z",
            windows: [quotaWindow("2026-11-29T15:00:00.000Z")],
          },
        },
      ]),
    );
    expect(tightestLimitWindow(pool!, now)).toMatchObject({
      label: "Gemini 3.1 Pro (High)",
      remainingPercent: 0,
    });
    expect(tightestLimitWindow(pool!, Date.parse("2026-11-29T15:00:00.000Z"))).toBeUndefined();
  });
});

describe("providerActivity", () => {
  it("sums one provider's tokens and ranks its days", () => {
    const daily: DailyTotals[] = [
      {
        day: "2026-11-27",
        costUsd: 0,
        totalTokens: 500,
        byProvider: new Map([
          ["antigravity", { costUsd: 0, totalTokens: 100 }],
          ["claude", { costUsd: 0, totalTokens: 400 }],
        ]),
      },
      {
        day: "2026-11-29",
        costUsd: 0,
        totalTokens: 900,
        byProvider: new Map([["antigravity", { costUsd: 0, totalTokens: 900 }]]),
      },
    ];
    expect(
      providerActivity(["2026-11-27", "2026-11-28", "2026-11-29"], daily, "antigravity"),
    ).toEqual({ totalTokens: 1_000, levels: [1, 0, 3] });
  });
});

describe("showsActivityCard", () => {
  const card = (presentations: LimitPresentations, recorded = false) =>
    showsActivityCard({
      pools: poolsOf(presentations),
      presentations,
      driver: antigravity,
      recorded,
    });

  it("shows for a usable agent, or one with recorded history", () => {
    expect(card(presentationsWith([{}]))).toBe(true);
    expect(card(presentationsWith([{ enabled: false }]))).toBe(false);
    expect(card(presentationsWith([{ installed: false }]))).toBe(false);
    expect(card(presentationsWith([{ availability: "unavailable" }]))).toBe(false);
    expect(card(presentationsWith([{ enabled: false }]), true)).toBe(true);
  });

  it("gives way to the limit card while a quota refusal is in effect", () => {
    expect(
      card(
        presentationsWith([
          {
            usageLimits: {
              checkedAt: "2026-11-29T09:00:00.000Z",
              windows: [quotaWindow("2026-11-29T15:00:00.000Z")],
            },
          },
        ]),
        true,
      ),
    ).toBe(false);
  });
});
