import { useAtomValue } from "@effect/atom-react";
import { collectLimitAccounts, collectLimitPools } from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { environmentPresentations } from "../../state/presentation";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { useSidebarMobile } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { barColor } from "../usage/UsageLimits";
import { type UsageRing, type UsageRingGauge, usageRingGauges } from "./sidebarUsageRings.logic";

const GAUGE_SIZE = 32;
const STROKE_WIDTH = 2.5;
const RING_GAP = 1.5;
const OUTER_RADIUS = GAUGE_SIZE / 2 - STROKE_WIDTH / 2 - 0.25;
const RING_RADII = [OUTER_RADIUS, OUTER_RADIUS - STROKE_WIDTH - RING_GAP] as const;

function RingArc({
  radius,
  percent,
  color,
}: {
  readonly radius: number;
  readonly percent: number;
  readonly color: string;
}) {
  const center = GAUGE_SIZE / 2;
  return (
    <>
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        strokeWidth={STROKE_WIDTH}
        className="stroke-muted"
      />
      {percent > 0 ? (
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={100 - percent}
          transform={`rotate(-90 ${center} ${center})`}
        />
      ) : null}
    </>
  );
}

function useRingLines(rings: readonly UsageRing[], now: number): readonly string[] {
  const gt = useGT();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  return rings.map(({ label, remainingPercent: remaining, refillsAt }) => {
    if (refillsAt === null) return gt`${{ label }}: ${{ remaining }}% left`;
    const time = formatUpcomingTimestamp(new Date(refillsAt).toISOString(), timestampFormat, now);
    return gt`${{ label }}: ${{ remaining }}% left · resets ${{ time }}`;
  });
}

function UsageRingButton({
  gauge,
  now,
  onOpen,
}: {
  readonly gauge: UsageRingGauge;
  readonly now: number;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const provider = providerClients.get(gauge.driver)?.label ?? String(gauge.driver);
  const title =
    gauge.accountCount > 1
      ? gt`${{ provider }} · ${{ count: gauge.accountCount }} accounts`
      : provider;
  const lines = useRingLines(gauge.rings, now);
  const color = barColor(gauge.driver);
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={[title, ...lines].join(". ")}
          onClick={onOpen}
          className="relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      }
      label={
        <div className="flex flex-col gap-0.5">
          <span className="text-foreground">{title}</span>
          {lines.map((line, index) => (
            <span key={gauge.rings[index]!.id} className="text-muted-foreground tabular-nums">
              {line}
            </span>
          ))}
        </div>
      }
    >
      <svg
        aria-hidden
        viewBox={`0 0 ${GAUGE_SIZE} ${GAUGE_SIZE}`}
        className="absolute inset-0 size-full"
      >
        {gauge.rings.map((ring, index) => (
          <RingArc
            key={ring.id}
            radius={RING_RADII[index]!}
            percent={ring.remainingPercent}
            color={color}
          />
        ))}
      </svg>
      <ProviderInstanceIcon
        driverKind={gauge.driver}
        displayName={provider}
        className="size-3.5"
        iconClassName="size-3 text-foreground/80"
      />
    </SharedTooltipTrigger>
  );
}

/** Each agent's usage limits as concentric rings: the session window outside, the next inside. */
export function SidebarUsageRings() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const now = Date.parse(`${useNowMinute()}:00.000Z`);
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const gauges = usageRingGauges(collectLimitPools(collectLimitAccounts(presentations), now), now);
  if (gauges.length === 0) return null;

  const openUsage = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/usage" });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2">
      {gauges.map((gauge) => (
        <UsageRingButton key={gauge.driver} gauge={gauge} now={now} onOpen={openUsage} />
      ))}
    </div>
  );
}
