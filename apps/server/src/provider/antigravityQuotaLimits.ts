import type {
  OrchestrationV2ProviderFailure,
  ServerProviderModel,
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { makeUsageLimits } from "@t3tools/provider-core/server/usageLimits";

import { ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE } from "./acp/AntigravityTurnOutcome.ts";

/** A plain rate limit also fails as `usage_limit`; only the quota refusal names a period reset. */
export function antigravityQuotaResetAt(failure: OrchestrationV2ProviderFailure): string | null {
  return failure.class === "usage_limit" && failure.message === ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE
    ? (failure.resetAt ?? null)
    : null;
}

const REFUSAL_WINDOW_PREFIX = "quota:";

/** Windows read through `agy usage` stay until the next read; only refusal windows expire here. */
function windowsBefore(
  limits: ServerProviderUsageLimits | undefined,
  now: number,
): ReadonlyArray<ServerProviderUsageWindow> {
  return (limits?.windows ?? []).filter(
    (window) =>
      !window.id.startsWith(REFUSAL_WINDOW_PREFIX) || Date.parse(window.resetsAt ?? "") > now,
  );
}

/** A quota refusal keeps the model's window spent until the reset it named or the next limits read. */
export function recordAntigravityQuotaExhausted(input: {
  readonly limits: ServerProviderUsageLimits | undefined;
  readonly models: ReadonlyArray<ServerProviderModel>;
  readonly model: string;
  readonly resetsAt: string;
  readonly checkedAt: string;
}): ServerProviderUsageLimits | undefined {
  const now = Date.parse(input.checkedAt);
  if (!(Date.parse(input.resetsAt) > now)) return liveAntigravityQuota(input.limits, now);
  const known = input.models.find(
    (model) => model.slug === input.model || model.aliases?.includes(input.model) === true,
  );
  const window: ServerProviderUsageWindow = {
    id: `${REFUSAL_WINDOW_PREFIX}${known?.slug ?? input.model}`,
    kind: "other",
    label: known?.name ?? input.model,
    // New-thread selections may name the default model by its alias.
    modelIds: known ? [known.slug, ...(known.aliases ?? [])] : [input.model],
    usedPercent: 100,
    resetsAt: input.resetsAt,
  };
  return makeUsageLimits({
    checkedAt: input.checkedAt,
    windows: [
      ...windowsBefore(input.limits, now).filter((entry) => entry.id !== window.id),
      window,
    ],
  });
}

/** Drops windows whose reset has passed; the reading keeps its time so a probe does not look newer. */
export function liveAntigravityQuota(
  limits: ServerProviderUsageLimits | undefined,
  now: number,
): ServerProviderUsageLimits | undefined {
  if (limits === undefined) return undefined;
  const windows = windowsBefore(limits, now);
  if (windows.length === limits.windows.length) return limits;
  return windows.length === 0 ? undefined : { ...limits, windows };
}
