import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { enumerateDays } from "@t3tools/shared/usageFormat";
import type { DailyTotals } from "@t3tools/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import "~/index.css";

import { render } from "../../../test/render";
import { NewThreadUsagePanel } from "./NewThreadUsageOverview";

const checkedAt = "2026-11-29T09:00:00.000Z";
const now = Date.parse("2026-11-29T10:00:00.000Z");
const days = enumerateDays("2026-09-01", "2026-11-29");

function provider(
  driver: string,
  displayName: string,
  usageLimits?: ServerProviderUsageLimits,
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    displayName,
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    ...(usageLimits ? { usageLimits } : {}),
  };
}

const claude = provider("claudeAgent", "Claude", {
  checkedAt,
  windows: [
    {
      id: "seven_day",
      kind: "weekly",
      label: "Weekly",
      usedPercent: 93,
      resetsAt: "2026-11-29T23:59:00.000Z",
    },
  ],
});

function presentationsWith(antigravity: ServerProvider) {
  return new Map([
    [
      EnvironmentId.make("mac"),
      {
        entry: { target: { label: "MacBook Pro" } },
        serverConfig: { providers: [claude, antigravity] },
      },
    ],
  ]);
}

// Antigravity history on four of the last seven days.
const tokensByDay: Record<string, number> = {
  "2026-11-23": 180_000,
  "2026-11-25": 420_000,
  "2026-11-26": 90_000,
  "2026-11-29": 510_000,
};
const daily: DailyTotals[] = Object.entries(tokensByDay).map(([day, totalTokens]) => ({
  day,
  costUsd: 0,
  totalTokens,
  byProvider: new Map([["antigravity", { costUsd: 0, totalTokens }]]),
}));
const merged = {
  totalTokens: 1_200_000,
  providers: [
    {
      provider: "antigravity" as const,
      costUsd: 0,
      totalTokens: 1_200_000,
      records: 4,
      sessions: 4,
      costShare: 0,
      tokenShare: 1,
    },
  ],
  daily,
};

function panelContainer() {
  const container = document.createElement("div");
  container.style.width = "560px";
  container.style.padding = "16px";
  container.style.background = "var(--background)";
  return container;
}

describe("NewThreadUsagePanel Antigravity card", () => {
  it("shows a week of activity beside the limits Antigravity does not report", async () => {
    await using screen = await render(
      <NewThreadUsagePanel
        presentations={presentationsWith(provider("antigravity", "Antigravity"))}
        now={now}
        days={days}
        merged={merged}
        canReadUsage={false}
      />,
      { container: panelContainer() },
    );

    await expect.element(screen.getByText("Antigravity")).toBeVisible();
    await expect.element(screen.getByText("1.20M")).toBeVisible();
    await expect.element(screen.getByText("Quota shows once a limit is reached")).toBeVisible();
    await expect.element(screen.getByText("Claude")).toBeVisible();
  });

  it("says when T3 has no Antigravity history to show", async () => {
    await using screen = await render(
      <NewThreadUsagePanel
        presentations={presentationsWith(provider("antigravity", "Antigravity"))}
        now={now}
        days={days}
        merged={undefined}
        canReadUsage={false}
      />,
      { container: panelContainer() },
    );

    await expect.element(screen.getByText("No activity recorded")).toBeVisible();
  });

  it("switches to the spent model's limit until the reset Antigravity reported", async () => {
    const limited = provider("antigravity", "Antigravity", {
      checkedAt,
      windows: [
        {
          id: "quota:gemini-pro-agent",
          kind: "other",
          label: "Gemini 3.1 Pro (High)",
          modelIds: ["gemini-pro-agent"],
          usedPercent: 100,
          resetsAt: "2026-11-29T14:30:00.000Z",
        },
      ],
    });
    await using screen = await render(
      <NewThreadUsagePanel
        presentations={presentationsWith(limited)}
        now={now}
        days={days}
        merged={merged}
        canReadUsage={false}
      />,
      { container: panelContainer() },
    );

    await expect.element(screen.getByText("Gemini 3.1 Pro (High)")).toBeVisible();
    await expect.element(screen.getByText("0%")).toBeVisible();
    await expect
      .element(screen.getByText("Quota shows once a limit is reached"))
      .not.toBeInTheDocument();

    await screen.rerender(
      <NewThreadUsagePanel
        presentations={presentationsWith(limited)}
        now={Date.parse("2026-11-29T14:30:00.000Z")}
        days={days}
        merged={merged}
        canReadUsage={false}
      />,
    );
    await expect.element(screen.getByText("Quota shows once a limit is reached")).toBeVisible();
  });
});
