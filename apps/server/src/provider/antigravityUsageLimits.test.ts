import type { AntigravitySettings } from "@t3tools/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HostProcess from "@t3tools/shared/HostProcess";

import { makeAntigravityUsageProbe } from "./antigravityUsageLimits.ts";

// Recorded from `agy usage --json` 1.5.22 (descriptions trimmed).
const USAGE_OUTPUT = {
  conversation_id: "",
  status: "SUCCESS",
  response: "",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 0.4327886402606964,
              reset_time: "2026-12-08T06:54:52Z",
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0,
              reset_time: "2026-12-02T20:37:12Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 1,
              reset_time: "1970-01-01T00:00:00Z",
            },
          ],
        },
      ],
    },
  },
};

const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

const probeWith = Effect.fn("probeWith")(function* (input: {
  readonly script: string;
  readonly version?: string | null;
  readonly signedIn?: boolean;
  readonly authMethod?: AntigravitySettings["authMethod"];
  readonly platform?: NodeJS.Platform;
  readonly userHome?: string;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-usage-" });
  const profileDirectory = path.join(root, "profile");
  if (input.signedIn !== false) {
    yield* fs.makeDirectory(path.join(profileDirectory, "antigravity-acp"), { recursive: true });
    yield* fs.writeFileString(
      path.join(profileDirectory, "antigravity-acp", "antigravity-oauth-token"),
      "instance-token",
    );
  }
  const executablePath = path.join(root, "agy");
  yield* fs.writeFileString(executablePath, `#!/bin/sh\n${input.script}\n`);
  yield* fs.chmod(executablePath, 0o755);
  const run = Effect.gen(function* () {
    const usage = yield* makeAntigravityUsageProbe({
      profileDirectory,
      authMethod: input.authMethod ?? "oauth-personal",
      environment: { PATH: "/usr/bin:/bin" },
      ...(input.userHome ? { userHome: input.userHome } : {}),
      executable: Effect.succeed({
        executablePath,
        version: input.version === undefined ? "1.5.22" : input.version,
      }),
    });
    return yield* usage.probe;
  });
  return yield* input.platform
    ? run.pipe(Effect.provideService(HostProcess.Platform, input.platform))
    : run;
});

// The fake agy is a POSIX shell script.
describe("Antigravity usage limits", () => {
  it.layer(NodeServices.layer)((it) => {
    it.effect("reads `agy usage --json` with the instance's sign-in", () =>
      Effect.gen(function* () {
        if (yield* HostProcess.isWindows) return;
        const limits = yield* probeWith({
          script: [
            `[ "$1 $2" = "usage --json" ] || exit 9`,
            `[ "$(cat "$HOME/.gemini/antigravity-cli/antigravity-oauth-token")" = instance-token ] || exit 8`,
            `printf '%s' ${shellQuote(JSON.stringify(USAGE_OUTPUT))}`,
          ].join("\n"),
        });
        expect(limits.unavailable).toBeUndefined();
        expect(limits.windows).toEqual([
          {
            id: "gemini-5h",
            kind: "session",
            label: "Gemini Models · 5-hour",
            usedPercent: 100,
            resetsAt: "2026-12-02T20:37:12.000Z",
            windowDurationMins: 300,
          },
          {
            id: "gemini-weekly",
            kind: "weekly",
            label: "Gemini Models · Weekly",
            usedPercent: expect.closeTo(56.72, 2),
            resetsAt: "2026-12-08T06:54:52.000Z",
            windowDurationMins: 10080,
          },
          {
            id: "3p-5h",
            kind: "session",
            label: "Claude and GPT models · 5-hour",
            usedPercent: 0,
            windowDurationMins: 300,
          },
        ]);
      }).pipe(Effect.scoped),
    );

    it.effect("groups Gemini 5-hour and weekly ahead of Claude and GPT windows", () =>
      Effect.gen(function* () {
        if (yield* HostProcess.isWindows) return;
        const payload = {
          ...USAGE_OUTPUT,
          command: {
            ...USAGE_OUTPUT.command,
            data: {
              groups: [
                {
                  name: "Claude and GPT models",
                  buckets: [
                    {
                      id: "3p-weekly",
                      name: "Weekly Limit Remaining",
                      window: "weekly",
                      remaining_fraction: 0.6,
                      reset_time: "2026-12-08T06:54:52Z",
                    },
                    {
                      id: "3p-5h",
                      name: "Five Hour Limit Remaining",
                      window: "5h",
                      remaining_fraction: 0.9,
                      reset_time: "2026-12-02T20:37:12Z",
                    },
                  ],
                },
                USAGE_OUTPUT.command.data.groups[0],
              ],
            },
          },
        };
        const limits = yield* probeWith({
          script: `printf '%s' ${shellQuote(JSON.stringify(payload))}`,
        });
        expect(limits.windows.map((window) => [window.id, window.label])).toEqual([
          ["gemini-5h", "Gemini Models · 5-hour"],
          ["gemini-weekly", "Gemini Models · Weekly"],
          ["3p-5h", "Claude and GPT models · 5-hour"],
          ["3p-weekly", "Claude and GPT models · Weekly"],
        ]);
      }).pipe(Effect.scoped),
    );

    it.effect(
      "reads macOS Keychain sign-in when no file token exists and unlinks Keychains for file tokens",
      () =>
        Effect.gen(function* () {
          if (yield* HostProcess.isWindows) return;
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-keychain-" });
          const profileDirectory = path.join(root, "profile");
          const userHome = path.join(root, "user-home");
          const keychainsDir = path.join(userHome, "Library", "Keychains");
          yield* fs.makeDirectory(keychainsDir, { recursive: true });
          yield* fs.writeFileString(path.join(keychainsDir, "login.keychain-db"), "keychain-data");
          // Seed a stale copied token to verify keyring mode cleans it up instead of reading it.
          const staleTokenPath = path.join(
            profileDirectory,
            "usage-home",
            ".gemini",
            "antigravity-cli",
            "antigravity-oauth-token",
          );
          yield* fs.makeDirectory(path.dirname(staleTokenPath), { recursive: true });
          yield* fs.writeFileString(staleTokenPath, "stale-token");

          const executablePath = path.join(root, "agy");
          yield* fs.writeFileString(
            executablePath,
            [
              "#!/bin/sh",
              `[ "$1 $2" = "usage --json" ] || exit 9`,
              `if [ -e "$HOME/.gemini/antigravity-cli/antigravity-oauth-token" ]; then`,
              `  [ ! -L "$HOME/Library/Keychains" ] || exit 11`,
              `  [ -n "$SSH_CONNECTION" ] || exit 12`,
              `else`,
              `  [ -L "$HOME/Library/Keychains" ] || exit 13`,
              `  [ -f "$HOME/Library/Keychains/login.keychain-db" ] || exit 14`,
              `  [ -z "$SSH_CONNECTION" ] || exit 15`,
              `  [ -z "$AGY_ACP_FORCE_FILE_STORAGE" ] || exit 16`,
              `fi`,
              `printf '%s' ${shellQuote(JSON.stringify(USAGE_OUTPUT))}`,
            ].join("\n"),
          );
          yield* fs.chmod(executablePath, 0o755);

          const usage = yield* makeAntigravityUsageProbe({
            profileDirectory,
            authMethod: "oauth-personal",
            environment: { PATH: "/usr/bin:/bin" },
            userHome,
            executable: Effect.succeed({ executablePath, version: "1.5.25" }),
          }).pipe(Effect.provideService(HostProcess.Platform, "darwin"));

          const keychainLimits = yield* usage.probe.pipe(
            Effect.provideService(HostProcess.Platform, "darwin"),
          );
          expect(keychainLimits.unavailable).toBeUndefined();
          expect(keychainLimits.windows.map((window) => window.id)).toEqual([
            "gemini-5h",
            "gemini-weekly",
            "3p-5h",
          ]);
          expect(yield* fs.exists(staleTokenPath)).toBe(false);

          // Once a profile file token appears, the Keychains link is removed so the file token stays isolated.
          const tokenPath = path.join(
            profileDirectory,
            "antigravity-acp",
            "antigravity-oauth-token",
          );
          yield* fs.makeDirectory(path.dirname(tokenPath), { recursive: true });
          yield* fs.writeFileString(tokenPath, "file-token");
          const fileLimits = yield* usage.probe.pipe(
            Effect.provideService(HostProcess.Platform, "darwin"),
          );
          expect(fileLimits.unavailable).toBeUndefined();
          expect(yield* fs.exists(path.join(keychainsDir, "login.keychain-db"))).toBe(true);
        }).pipe(Effect.scoped),
    );

    it.effect(
      "requires a profile token for Linux personal sign-in and probes keyring for Enterprise",
      () =>
        Effect.gen(function* () {
          if (yield* HostProcess.isWindows) return;
          const personal = yield* probeWith({
            platform: "linux",
            authMethod: "oauth-personal",
            signedIn: false,
            script: "exit 9",
          });
          expect(personal.windows).toEqual([]);
          expect(personal.unavailable).toMatchObject({
            reason: "unsupported",
            message: expect.stringContaining("Sign in"),
          });

          const enterprise = yield* probeWith({
            platform: "linux",
            authMethod: "oauth-business",
            signedIn: false,
            script: [
              `[ -z "$SSH_CONNECTION" ] || exit 15`,
              `printf '%s' ${shellQuote(JSON.stringify(USAGE_OUTPUT))}`,
            ].join("\n"),
          });
          expect(enterprise.unavailable).toBeUndefined();
          expect(enterprise.windows.map((window) => window.id)).toEqual([
            "gemini-5h",
            "gemini-weekly",
            "3p-5h",
          ]);
        }).pipe(Effect.scoped),
    );

    it.effect.each([
      {
        name: "a runtime older than 1.5.22",
        version: "1.5.21",
        script: "exit 9",
        expected: { reason: "unsupported", message: expect.stringContaining("1.5.22") },
      },
      {
        name: "an unversioned runtime without the subcommand",
        version: null,
        script: `echo 'Error: unexpected argument "usage".' >&2; exit 1`,
        expected: { reason: "unsupported", message: expect.stringContaining("1.5.22") },
      },
      {
        name: "a signed-out CLI",
        script: "echo 'Error: Please sign in to view account usage.' >&2; exit 1",
        expected: { reason: "unsupported", message: expect.stringContaining("Sign in") },
      },
      {
        name: "a failed read",
        script: "echo 'Error: network unreachable' >&2; exit 1",
        expected: { reason: "probeFailed" },
      },
      {
        name: "an unexpected payload",
        script: `echo '{"status":"SUCCESS","command":{"name":"usage","data":{}}}'`,
        expected: { reason: "probeFailed" },
      },
    ])("reports $name as unavailable", ({ script, version, expected }) =>
      Effect.gen(function* () {
        if (yield* HostProcess.isWindows) return;
        const limits = yield* probeWith({ script, ...(version === undefined ? {} : { version }) });
        expect(limits.windows).toEqual([]);
        expect(limits.unavailable).toMatchObject(expected);
      }).pipe(Effect.scoped),
    );
  });
});
