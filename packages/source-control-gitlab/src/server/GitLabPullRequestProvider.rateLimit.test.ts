import { VcsProcessExitError } from "@t3tools/contracts";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import * as TestSourceControlHost from "@t3tools/source-control-testing/TestSourceControlHost";

import * as GitLabCli from "./GitLabCli.ts";
import * as GitLabPullRequestCli from "./GitLabPullRequestCli.ts";
import * as GitLabPullRequestProvider from "./GitLabPullRequestProvider.ts";

it.effect("reports activity as rate limited when only the reactions endpoint is", () =>
  Effect.gen(function* () {
    const provider = yield* GitLabPullRequestProvider.make.pipe(
      Effect.provide(
        GitLabPullRequestCli.layer.pipe(
          Layer.provide(GitLabCli.layer),
          Layer.provide(
            TestSourceControlHost.layer({
              process: {
                run: (input) =>
                  input.args[1] === "graphql"
                    ? Effect.fail(
                        new VcsProcessExitError({
                          operation: input.operation,
                          command: input.command,
                          cwd: input.cwd,
                          exitCode: 1,
                          detail: "API rate limit exceeded.",
                          failureKind: "rate-limited",
                        }),
                      )
                    : Effect.succeed(TestSourceControlHost.processOutput("[]")),
              },
            }),
          ),
          Layer.provide(SourceControlRateLimit.layer),
          Layer.provide(FileSystem.layerNoop({})),
        ),
      ),
    );
    const reference = {
      cwd: "/repo",
      repository: "acme/web",
      host: "gitlab.example.test",
      number: 1,
    };

    expect(yield* Effect.result(provider.getChangeRequestActivity(reference))).toMatchObject({
      _tag: "Failure",
      failure: {
        _tag: "PullRequestProviderError",
        reason: "rate-limited",
        cause: { _tag: "GitLabCliRateLimitError" },
      },
    });
  }),
);

it.effect("batches concurrent GitLab summary reads into one GraphQL call", () =>
  Effect.gen(function* () {
    const calls: Array<ReadonlyArray<string>> = [];
    const provider = yield* GitLabPullRequestProvider.make.pipe(
      Effect.provide(
        GitLabPullRequestCli.layer.pipe(
          Layer.provide(GitLabCli.layer),
          Layer.provide(
            TestSourceControlHost.layer({
              process: {
                run: (input) => {
                  calls.push(input.args);
                  const body = JSON.parse(input.stdin ?? "{}") as {
                    variables?: { iids?: ReadonlyArray<string> };
                  };
                  const iids = body.variables?.iids ?? [];
                  return Effect.succeed(
                    TestSourceControlHost.processOutput(
                      JSON.stringify({
                        data: {
                          metadata: { enterprise: true },
                          project: {
                            mergeRequests: {
                              nodes: iids.map((iid) => ({
                                iid,
                                title: `MR ${iid}`,
                                webUrl: `https://gitlab.example.test/acme/web/-/merge_requests/${iid}`,
                                state: "opened",
                                draft: false,
                                updatedAt: "2026-07-02T00:00:00Z",
                                mergedAt: null,
                                closedAt: null,
                                sourceBranch: `feat-${iid}`,
                                targetBranch: "main",
                                conflicts: false,
                                mergeStatusEnum: "CAN_BE_MERGED",
                                detailedMergeStatus: "MERGEABLE",
                                diffHeadSha: "a".repeat(40),
                                autoMergeEnabled: false,
                                squashOnMerge: false,
                                author: { username: "alice", name: "Alice", avatarUrl: null },
                                diffStatsSummary: { additions: 5, deletions: 2, fileCount: 1 },
                                approved: true,
                                approvedBy: { nodes: [{ username: "bob" }] },
                                reviewers: { nodes: [] },
                                headPipeline: { status: "SUCCESS" },
                              })),
                            },
                          },
                        },
                      }),
                    ),
                  );
                },
              },
            }),
          ),
          Layer.provide(SourceControlRateLimit.layer),
          Layer.provide(FileSystem.layerNoop({})),
        ),
      ),
    );
    expect(provider.batchesReads).toBe(true);
    const summaries = yield* Effect.forEach(
      [1, 2, 3, 4, 5],
      (number) =>
        provider.getChangeRequestSummary!({
          cwd: "/repo",
          repository: "acme/web",
          host: "gitlab.example.test",
          number,
        }),
      { concurrency: 5 },
    );
    expect(calls).toHaveLength(1);
    expect(summaries.map((s) => [s.number, s.reviewDecision, s.checksState, s.additions])).toEqual([
      [1, "approved", "passing", 5],
      [2, "approved", "passing", 5],
      [3, "approved", "passing", 5],
      [4, "approved", "passing", 5],
      [5, "approved", "passing", 5],
    ]);
  }),
);

it.effect("uses one plain REST call for previews and reuses cached details when warm", () =>
  Effect.gen(function* () {
    const paths: string[] = [];
    const provider = yield* GitLabPullRequestProvider.make.pipe(
      Effect.provide(
        GitLabPullRequestCli.layer.pipe(
          Layer.provide(GitLabCli.layer),
          Layer.provide(
            TestSourceControlHost.layer({
              process: {
                run: (input) => {
                  paths.push(input.args[1] ?? "");
                  return Effect.succeed(
                    TestSourceControlHost.processOutput(
                      JSON.stringify(
                        input.args[1] === "graphql"
                          ? {
                              data: {
                                project: {
                                  mergeRequest: {
                                    userPermissions: { adminMergeRequest: true },
                                    diffStatsSummary: { additions: 3, deletions: 1 },
                                  },
                                },
                              },
                            }
                          : input.args[1]?.includes("merge_requests/")
                            ? {
                                iid: 7,
                                title: "Preview MR",
                                web_url: "https://gitlab.example.test/acme/web/-/merge_requests/7",
                                source_branch: "feat",
                                target_branch: "main",
                                created_at: "2026-07-01T00:00:00Z",
                                updated_at: "2026-07-02T00:00:00Z",
                              }
                            : { merge_method: "merge", squash_option: "default_off" },
                      ),
                    ),
                  );
                },
              },
            }),
          ),
          Layer.provide(SourceControlRateLimit.layer),
          Layer.provide(FileSystem.layerNoop({})),
        ),
      ),
    );
    const reference = {
      cwd: "/repo",
      repository: "acme/web",
      host: "gitlab.example.test",
      number: 7,
    };
    const coldPreview = yield* provider.getChangeRequestPreview!(reference);
    expect(coldPreview.title).toBe("Preview MR");
    expect(paths).toEqual(["projects/acme%2Fweb/merge_requests/7"]);

    paths.length = 0;
    const detail = yield* provider.getChangeRequest(reference);
    expect({ additions: detail.additions, deletions: detail.deletions }).toEqual({
      additions: 3,
      deletions: 1,
    });
    // Folded diffStatsSummary avoids a separate listMergeRequestStats call.
    expect(paths).toHaveLength(3);

    paths.length = 0;
    const warmPreview = yield* provider.getChangeRequestPreview!(reference);
    expect(warmPreview.title).toBe("Preview MR");
    expect(paths).toEqual([]);
  }),
);
