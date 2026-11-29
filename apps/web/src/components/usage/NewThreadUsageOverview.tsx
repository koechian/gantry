import { T, msg, useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import type { ProviderDriverKind, UsageProviderKind } from "@t3tools/contracts";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitPool,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import type { DailyTotals, MergedUsage } from "@t3tools/shared/usageMerge";
import { enumerateDays, formatTokens, formatUsd, makeWindow } from "@t3tools/shared/usageFormat";
import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { environmentPresentations } from "../../state/presentation";
import { useUsage } from "../../state/usage";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import {
  DitheredAreaChart,
  DitheredDayStrip,
  DitheredHeatmap,
  DitheredMeter,
  HEATMAP_DAY_PITCH,
} from "./DitheredUsageVisuals";
import { PaceIcon, barColor } from "./UsageLimits";
import { PROVIDER_ORDER, PROVIDER_PRESENTATION, providersWithUsage } from "./usageProviders";
import {
  buildActivityGrid,
  providerActivity,
  showsActivityCard,
  tightestLimitWindow,
  type ActivityGrid,
} from "./newThreadUsage.logic";

// The Usage page offers the same 90-day window, so both share one cached summary.
const ACTIVITY_DAYS = 90;
const TREND_DAYS = 30;
const PROVIDER_ACTIVITY_DAYS = 7;
// Antigravity reports its quota only by refusing a turn, so until then its card shows activity.
const ACTIVITY_ONLY_PROVIDER: UsageProviderKind = "antigravity";
const WEEKDAY_LABELS = [
  { key: "sun", label: "" },
  { key: "mon", label: msg("Mon") },
  { key: "tue", label: "" },
  { key: "wed", label: msg("Wed") },
  { key: "thu", label: "" },
  { key: "fri", label: msg("Fri") },
  { key: "sat", label: "" },
] as const;
const MONTH_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" });

function OverviewCard({
  title,
  aside,
  children,
}: {
  readonly title: ReactNode;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/60 bg-card/70 px-3 py-2.5">
      <header className="flex items-center justify-between gap-2 text-xs">
        <h2 className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">{title}</h2>
        {aside ? (
          <span className="shrink-0 text-muted-foreground tabular-nums">{aside}</span>
        ) : null}
      </header>
      {children}
    </section>
  );
}

function ProviderCardTitle({ driver }: { readonly driver: ProviderDriverKind }) {
  const label = providerClients.get(driver)?.label ?? String(driver);
  return (
    <>
      <ProviderInstanceIcon
        driverKind={driver}
        displayName={label}
        className="size-4"
        iconClassName="size-3.5 text-foreground/80"
      />
      <span className="truncate">{label}</span>
    </>
  );
}

function LimitPoolCard({ pool, now }: { readonly pool: LimitPool; readonly now: number }) {
  const gt = useGT();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const window = tightestLimitWindow(pool, now);
  if (!window) return null;
  const nextRefill = window.resets.find((reset) => reset.restoresPercent > 0);
  return (
    <OverviewCard title={<ProviderCardTitle driver={pool.driver} />} aside={window.label}>
      <p className="flex items-baseline gap-1.5">
        <span className="text-xl font-semibold text-foreground tabular-nums">
          {window.remainingPercent}%
        </span>
        <span className="text-xs text-muted-foreground">
          {pool.accounts.length > 1
            ? gt`left across ${{ count: pool.accounts.length }} accounts`
            : gt`left`}
        </span>
        {window.pace ? <PaceIcon pace={window.pace} /> : null}
      </p>
      <DitheredMeter
        percent={window.remainingPercent}
        color={barColor(pool.driver)}
        label={gt`${{ percent: window.remainingPercent }}% of the ${{ window: window.label.toLowerCase() }} limit left`}
      />
      <p className="truncate text-xs text-muted-foreground tabular-nums">
        {nextRefill
          ? `+${nextRefill.restoresPercent}% ${formatUpcomingTimestamp(
              new Date(nextRefill.at).toISOString(),
              timestampFormat,
              now,
            )}`
          : gt`No refill scheduled`}
      </p>
    </OverviewCard>
  );
}

interface ActivitySummary {
  readonly days: readonly string[];
  readonly daily: readonly DailyTotals[];
  /** False when the usage summary holds none of this agent's history. */
  readonly recorded: boolean;
}

function ProviderActivityCard({
  provider,
  days,
  daily,
  recorded,
}: ActivitySummary & { readonly provider: UsageProviderKind }) {
  const gt = useGT();
  const { driverKind } = PROVIDER_PRESENTATION[provider];
  const activity = providerActivity(days, daily, provider);
  return (
    <OverviewCard
      title={<ProviderCardTitle driver={driverKind} />}
      aside={gt`${{ days: days.length }} days`}
    >
      {/* Fixed to the big figure's line height so both states keep the limit cards' height. */}
      <p className="flex h-7 items-baseline gap-1.5">
        {recorded ? (
          <>
            <span className="text-xl font-semibold text-foreground tabular-nums">
              {formatTokens(activity.totalTokens)}
            </span>
            <span className="text-xs text-muted-foreground">{gt`tokens`}</span>
          </>
        ) : (
          <span className="self-center truncate text-sm text-muted-foreground">
            {gt`No activity recorded`}
          </span>
        )}
      </p>
      <DitheredDayStrip
        levels={activity.levels}
        color={barColor(driverKind)}
        label={gt`${{ tokens: formatTokens(activity.totalTokens) }} tokens in the last ${{ days: days.length }} days`}
      />
      <p className="truncate text-xs text-muted-foreground">
        {gt`Quota shows once a limit is reached`}
      </p>
    </OverviewCard>
  );
}

function ActivityHeatmap({ grid }: { readonly grid: ActivityGrid }) {
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="flex gap-1.5 text-3xs text-muted-foreground">
      <div aria-hidden className="mt-3.5 grid grid-rows-7">
        {WEEKDAY_LABELS.map(({ key, label }) => (
          <span key={key} className="h-3 leading-3">
            {label ? m(label) : ""}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1 overflow-hidden">
        <div aria-hidden className="relative h-3.5">
          {grid.monthLabels.map((label) => (
            <span
              key={label.day}
              className="absolute"
              style={{ left: label.week * HEATMAP_DAY_PITCH }}
            >
              {MONTH_FORMAT.format(new Date(`${label.day}T00:00:00Z`))}
            </span>
          ))}
        </div>
        <DitheredHeatmap
          grid={grid}
          label={gt`${{ tokens: formatTokens(grid.totalTokens) }} tokens in the last ${{ days: ACTIVITY_DAYS }} days`}
        />
      </div>
    </div>
  );
}

function sumCost(days: readonly string[], daily: readonly DailyTotals[]): number {
  const included = new Set(days);
  return daily.reduce((sum, entry) => (included.has(entry.day) ? sum + entry.costUsd : sum), 0);
}

function LimitCardGrid({
  pools,
  now,
  activity,
}: {
  readonly pools: readonly LimitPool[];
  readonly now: number;
  readonly activity: ActivitySummary | null;
}) {
  if (pools.length === 0 && activity === null) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      {pools.map((pool) => (
        <LimitPoolCard key={pool.driver} pool={pool} now={now} />
      ))}
      {activity ? <ProviderActivityCard provider={ACTIVITY_ONLY_PROVIDER} {...activity} /> : null}
    </div>
  );
}

/** Limits, recent usage and activity under the empty composer. */
export function NewThreadUsageOverview() {
  const [now] = useState(() => Date.now());
  // useUsage compares the window by identity, so it must stay stable across renders.
  const [usageWindow] = useState(() => makeWindow(ACTIVITY_DAYS));
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const { shown, selectedEnvironments } = useUsage(usageWindow);
  return (
    <NewThreadUsagePanel
      presentations={presentations}
      now={now}
      days={enumerateDays(usageWindow.sinceDay, usageWindow.untilDay)}
      merged={shown?.merged}
      canReadUsage={selectedEnvironments.some((environment) => environment.canReadDiagnostics)}
    />
  );
}

export function NewThreadUsagePanel({
  presentations,
  now,
  days,
  merged,
  canReadUsage,
}: {
  readonly presentations: LimitPresentations;
  readonly now: number;
  /** The usage window's days, oldest first. */
  readonly days: readonly string[];
  readonly merged: Pick<MergedUsage, "providers" | "daily" | "totalTokens"> | undefined;
  readonly canReadUsage: boolean;
}) {
  const gt = useGT();
  const pools = collectLimitPools(collectLimitAccounts(presentations), now).filter(
    (pool) => tightestLimitWindow(pool, now) !== undefined,
  );
  const trendDays = days.slice(-TREND_DAYS);
  const providersWithData = new Set(merged ? providersWithUsage(merged.providers) : []);
  const providers = PROVIDER_ORDER.filter((provider) => providersWithData.has(provider));
  const showUsage = canReadUsage && merged !== undefined && merged.totalTokens > 0;
  const recorded = providersWithData.has(ACTIVITY_ONLY_PROVIDER);
  const activity = showsActivityCard({
    pools,
    presentations,
    driver: PROVIDER_PRESENTATION[ACTIVITY_ONLY_PROVIDER].driverKind,
    recorded,
  })
    ? { days: days.slice(-PROVIDER_ACTIVITY_DAYS), daily: merged?.daily ?? [], recorded }
    : null;

  if (pools.length === 0 && !showUsage && activity === null) return null;

  return (
    <div className="flex flex-col gap-2">
      <LimitCardGrid pools={pools} now={now} activity={activity} />
      {showUsage ? (
        <div className="grid grid-cols-2 gap-2">
          <OverviewCard
            title={
              <Link
                to="/usage"
                className="inline-flex items-center gap-0.5 transition-colors hover:text-muted-foreground"
              >
                <T>Usage</T>
                <ArrowUpRightIcon className="size-3" aria-hidden />
              </Link>
            }
            aside={gt`${{ cost: formatUsd(sumCost(trendDays, merged.daily)) }} · ${{ days: TREND_DAYS }} days`}
          >
            <DitheredAreaChart providers={providers} days={trendDays} daily={merged.daily} />
          </OverviewCard>
          <ActivityCard days={days} daily={merged.daily} />
        </div>
      ) : null}
    </div>
  );
}

function ActivityCard({
  days,
  daily,
}: {
  readonly days: readonly string[];
  readonly daily: readonly DailyTotals[];
}) {
  const gt = useGT();
  const grid = buildActivityGrid(days, daily);
  return (
    <OverviewCard
      title={gt`Activity`}
      aside={gt`${{ tokens: formatTokens(grid.totalTokens) }} tokens`}
    >
      <ActivityHeatmap grid={grid} />
    </OverviewCard>
  );
}
