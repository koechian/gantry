import {
  ANTIGRAVITY_DEFAULT_MODEL,
  type OrchestrationV2ProviderFailure,
  type ServerProviderModel,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE } from "./acp/AntigravityTurnOutcome.ts";
import {
  antigravityQuotaResetAt,
  liveAntigravityQuota,
  recordAntigravityQuotaExhausted,
} from "./antigravityQuotaLimits.ts";

const checkedAt = "2026-11-29T10:00:00.000Z";
const resetsAt = "2026-11-29T15:00:00.000Z";
const models: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "gemini-3.7-flash-high",
    name: "Gemini 3.7 Flash (High)",
    isCustom: false,
    isDefault: true,
    aliases: [ANTIGRAVITY_DEFAULT_MODEL],
    capabilities: null,
  },
  { slug: "gemini-pro-agent", name: "Gemini 3.1 Pro (High)", isCustom: false, capabilities: null },
];

const failure = (
  overrides: Partial<OrchestrationV2ProviderFailure>,
): OrchestrationV2ProviderFailure => ({
  class: "usage_limit",
  message: ANTIGRAVITY_QUOTA_EXHAUSTED_MESSAGE,
  code: "QUOTA_EXHAUSTED",
  retryable: true,
  resetAt: resetsAt,
  ...overrides,
});

describe("antigravityQuotaResetAt", () => {
  it("reads the reset of a quota refusal only", () => {
    expect(antigravityQuotaResetAt(failure({}))).toBe(resetsAt);
    expect(antigravityQuotaResetAt(failure({ resetAt: null }))).toBeNull();
    // A plain 429 also fails as usage_limit, but its retry delay is not the quota period.
    expect(
      antigravityQuotaResetAt(
        failure({ message: "Too many requests", code: "RESOURCE_EXHAUSTED" }),
      ),
    ).toBeNull();
    expect(antigravityQuotaResetAt(failure({ class: "provider_error" }))).toBeNull();
  });
});

describe("recordAntigravityQuotaExhausted", () => {
  it("spends the refused model's window until the reported reset", () => {
    expect(
      recordAntigravityQuotaExhausted({
        limits: undefined,
        models,
        model: "gemini-pro-agent",
        resetsAt,
        checkedAt,
      }),
    ).toEqual({
      checkedAt,
      windows: [
        {
          id: "quota:gemini-pro-agent",
          kind: "other",
          label: "Gemini 3.1 Pro (High)",
          modelIds: ["gemini-pro-agent"],
          usedPercent: 100,
          resetsAt,
        },
      ],
    });
  });

  it("matches the default model under its slug and its alias", () => {
    const limits = recordAntigravityQuotaExhausted({
      limits: undefined,
      models,
      model: ANTIGRAVITY_DEFAULT_MODEL,
      resetsAt,
      checkedAt,
    });
    expect(limits?.windows[0]).toMatchObject({
      id: "quota:gemini-3.7-flash-high",
      label: "Gemini 3.7 Flash (High)",
      modelIds: ["gemini-3.7-flash-high", ANTIGRAVITY_DEFAULT_MODEL],
    });
  });

  it("keeps other models' windows, replaces the same model's, and drops elapsed ones", () => {
    const first = recordAntigravityQuotaExhausted({
      limits: undefined,
      models,
      model: "gemini-pro-agent",
      resetsAt,
      checkedAt,
    });
    const second = recordAntigravityQuotaExhausted({
      limits: first,
      models,
      model: "gemini-3.7-flash-high",
      resetsAt: "2026-11-29T12:00:00.000Z",
      checkedAt,
    });
    expect(second?.windows.map((window) => window.id)).toEqual([
      "quota:gemini-3.7-flash-high",
      "quota:gemini-pro-agent",
    ]);
    const later = recordAntigravityQuotaExhausted({
      limits: second,
      models,
      model: "gemini-pro-agent",
      resetsAt: "2026-11-29T20:00:00.000Z",
      checkedAt: "2026-11-29T13:00:00.000Z",
    });
    expect(later?.windows).toEqual([
      expect.objectContaining({
        id: "quota:gemini-pro-agent",
        resetsAt: "2026-11-29T20:00:00.000Z",
      }),
    ]);
  });

  it("names an unknown model by its id and ignores a reset already past", () => {
    expect(
      recordAntigravityQuotaExhausted({
        limits: undefined,
        models: [],
        model: "claude-opus",
        resetsAt,
        checkedAt,
      })?.windows[0],
    ).toMatchObject({ label: "claude-opus", modelIds: ["claude-opus"] });
    expect(
      recordAntigravityQuotaExhausted({
        limits: undefined,
        models,
        model: "gemini-pro-agent",
        resetsAt: checkedAt,
        checkedAt,
      }),
    ).toBeUndefined();
  });
});

describe("liveAntigravityQuota", () => {
  const limits = recordAntigravityQuotaExhausted({
    limits: undefined,
    models,
    model: "gemini-pro-agent",
    resetsAt,
    checkedAt,
  });

  it("keeps the same reading while its window has not reset", () => {
    expect(liveAntigravityQuota(limits, Date.parse(checkedAt))).toBe(limits);
  });

  it("clears the reading once every window has reset", () => {
    expect(liveAntigravityQuota(limits, Date.parse(resetsAt))).toBeUndefined();
    expect(liveAntigravityQuota(undefined, Date.parse(checkedAt))).toBeUndefined();
  });

  it("leaves windows read through agy usage for the next read to replace", () => {
    const read = {
      checkedAt,
      windows: [
        { id: "gemini-5h", kind: "session" as const, label: "Gemini · 5-hour", usedPercent: 0 },
        {
          id: "gemini-weekly",
          kind: "weekly" as const,
          label: "Gemini · Weekly",
          usedPercent: 40,
          resetsAt: checkedAt,
        },
      ],
    };
    const refused = recordAntigravityQuotaExhausted({
      limits: read,
      models,
      model: "gemini-pro-agent",
      resetsAt,
      checkedAt,
    });
    expect(refused?.windows.map((window) => window.id)).toEqual([
      "gemini-5h",
      "gemini-weekly",
      "quota:gemini-pro-agent",
    ]);
    expect(liveAntigravityQuota(refused, Date.parse(resetsAt))?.windows).toEqual(read.windows);
  });
});
