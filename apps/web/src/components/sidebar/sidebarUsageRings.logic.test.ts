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
import { describe, expect, it } from "vite-plus/test";

import { usageRingGauges } from "./sidebarUsageRings.logic";

const now = Date.parse("2026-12-04T09:00:00.000Z");
const claude = ProviderDriverKind.make("claudeAgent");

function window(
  kind: ServerProviderUsageWindow["kind"],
  usedPercent: number,
  resetsAt: string,
): ServerProviderUsageWindow {
  return { id: kind, kind, label: kind, usedPercent, resetsAt };
}

function gaugesFor(windows: readonly ServerProviderUsageWindow[], at = now) {
  const presentations: LimitPresentations = new Map([
    [
      EnvironmentId.make("environment-1"),
      {
        entry: { target: { label: "This Mac" } },
        serverConfig: {
          providers: [
            {
              instanceId: ProviderInstanceId.make("claudeAgent"),
              driver: claude,
              enabled: true,
              installed: true,
              status: "ready",
              auth: { status: "authenticated", label: "Claude account" },
              usageLimits: { checkedAt: "2026-12-04T08:55:00.000Z", windows: [...windows] },
            } as unknown as ServerProvider,
          ],
        },
      },
    ],
  ]);
  return usageRingGauges(collectLimitPools(collectLimitAccounts(presentations), at), at);
}

describe("usageRingGauges", () => {
  it("puts the session window on the outer ring and the weekly one inside it", () => {
    const [gauge] = gaugesFor([
      window("weekly", 20, "2026-12-08T00:00:00.000Z"),
      window("session", 70, "2026-12-04T11:00:00.000Z"),
      window("monthly", 5, "2026-12-31T00:00:00.000Z"),
    ]);
    expect(gauge).toMatchObject({ driver: claude, accountCount: 1 });
    expect(gauge!.rings.map(({ id, remainingPercent }) => ({ id, remainingPercent }))).toEqual([
      { id: "session", remainingPercent: 30 },
      { id: "weekly", remainingPercent: 80 },
    ]);
    expect(gauge!.rings[0]!.refillsAt).toBe(Date.parse("2026-12-04T11:00:00.000Z"));
  });

  it("drops a window once it has reset, and the agent once none is left", () => {
    const windows = [window("session", 100, "2026-12-04T10:00:00.000Z")];
    expect(gaugesFor(windows)).toHaveLength(1);
    expect(gaugesFor(windows, Date.parse("2026-12-04T10:00:00.000Z"))).toEqual([]);
  });
});
