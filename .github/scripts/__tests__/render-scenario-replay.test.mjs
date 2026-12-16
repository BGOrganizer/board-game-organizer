import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { compareRenderReports } from "../../../scripts/performance/compare-render-reports.mjs";
import { confirmedResultRowReplay } from "../../../scripts/performance/confirmed-result-row-replay.mjs";
import { mobileProfileOwnerReplay } from "../../../scripts/performance/mobile-profile-owner-replay.mjs";
import { webMainListsReplay } from "../../../scripts/performance/web-main-lists-replay.mjs";

const replay = confirmedResultRowReplay;
const currentRef = "a".repeat(40);
const runnerId = "replay-test";
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

function sample(name, duration = 10) {
  return {
    name,
    type: "render",
    runs: 10,
    durations: Array.from({ length: 10 }, (_, index) => duration + (index - 4.5) * 0.02),
    meanDuration: duration,
    stdevDuration: 0.06,
    warmupDurations: [duration],
    counts: Array(10).fill(4),
    meanCount: 4,
    stdevCount: 0,
  };
}

function comparisonFixture(
  t,
  { baseline, changed, duration, changeFixture, web = false, profile = false } = {},
) {
  const app = web ? "web" : "mobile";
  const scenario = web
    ? "Main list owners: Groups Events History cached reentry and real authoritative refresh"
    : profile
      ? "actual Profile: cached Activity Player Collection entry and reentry preserve independent drafts without HTTP"
      : replay.scenario;
  const replacement = web ? webMainListsReplay : profile ? mobileProfileOwnerReplay : undefined;
  const fixture = replacement ?? replay;
  const fixtureField = replacement?.fixtureDigest ?? "confirmedResultRowFixtureSha256";
  const dir = mkdtempSync(join(tmpdir(), "bgo-render-replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = {
    baseline: join(dir, "baseline.perf"),
    current: join(dir, "current.perf"),
    output: join(dir, "comparison.json"),
    provenance: join(dir, "provenance.json"),
    budgets: join(dir, `apps/${app}/performance/renderCommitBudgets.ts`),
  };
  mkdirSync(dirname(files.budgets), { recursive: true });
  writeFileSync(
    files.budgets,
    `export const renderCommitBudgets = ${JSON.stringify({ [scenario]: web ? 95 : profile ? 70 : 6 })}\n`,
  );
  const former = replacement ? [sample(scenario)] : [sample(replay.previous), sample(scenario)];
  if (changed) former.push(sample(changed));
  writeFileSync(files.baseline, former.map((row) => JSON.stringify(row)).join("\n"));
  writeFileSync(files.current, JSON.stringify(sample(scenario, duration)));
  const archive = join(dir, fixture.archive);
  writeFileSync(archive, "fixture used by both phases");
  const shared = {
    budgetSha256: hash(files.budgets),
    instrumentationSha256: "b".repeat(64),
    lockfileSha256: "c".repeat(64),
    [fixtureField]: hash(archive),
    runner: {
      id: runnerId,
      hostname: hostname(),
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      flags: [
        "--expose-gc",
        "--no-concurrent-sweeping",
        "--max-old-space-size=1024",
        "--max-opt=1",
      ],
    },
    startedAt: "2026-11-30T00:00:00.000Z",
    finishedAt: "2026-11-30T00:00:00.000Z",
  };
  if (changeFixture) writeFileSync(archive, "different fixture");
  const baselineRef = baseline ?? fixture.baseline;
  writeFileSync(
    files.provenance,
    JSON.stringify({
      version: 1,
      app,
      baseline: {
        ...shared,
        commitHash: baselineRef,
        reportSha256: hash(files.baseline),
        scenarios: former.map(({ name }) => name),
        ...(replacement && { [replacement.originalDigest]: replacement.originalSha256 }),
      },
      current: { ...shared, commitHash: currentRef, reportSha256: hash(files.current) },
    }),
  );
  return {
    args: [
      "--app",
      app,
      "--baseline-ref",
      baselineRef,
      "--current-ref",
      currentRef,
      "--runner-id",
      runnerId,
      ...Object.entries(files).flatMap(([name, path]) => [`--${name}`, path]),
    ],
    output: () => JSON.parse(readFileSync(files.output, "utf8")),
  };
}

function compare(t, options) {
  const { args, output } = comparisonFixture(t, options);
  const result = spawnSync(
    process.execPath,
    ["scripts/performance/compare-render-reports.mjs", ...args],
    { encoding: "utf8" },
  );
  return { result, output };
}

test("the approved replacement keeps the old measurement and compares the two complete rows", (t) => {
  const { result, output } = compare(t);
  assert.equal(result.status, 0, result.stderr);
  const report = output();
  assert.deepEqual(
    report.removed.map(({ name }) => name),
    [replay.previous],
  );
  assert.deepEqual(report.superseded, [replay.previous]);
  assert.deepEqual(report.added, []);
});

test("the replay never exempts a different removed scenario or an actual slowdown", (t) => {
  const removed = compare(t, { changed: "Unrelated benchmark" });
  assert.equal(removed.result.status, 1);
  assert.deepEqual(removed.output().gate.reasons, [
    "Removed measured scenario: Unrelated benchmark",
  ]);
  const slow = compare(t, { duration: 13 });
  assert.equal(slow.result.status, 1);
  assert.deepEqual(slow.output().gate.reasons, [
    `Significant duration regression: ${replay.scenario}`,
  ]);
});

test("the replay requires the exact historical commit and identical fixture", async (t) => {
  for (const options of [{ baseline: "d".repeat(40) }, { changeFixture: true }]) {
    const { args } = comparisonFixture(t, options);
    await assert.rejects(
      compareRenderReports(args),
      /Missing matched full-row replay or its fixture provenance/,
    );
  }
});

test("the Web replay compares the same scenario and still rejects a slowdown", (t) => {
  const matched = compare(t, { web: true });
  assert.equal(matched.result.status, 0, matched.result.stderr);
  assert.deepEqual(matched.output().added, []);
  assert.deepEqual(matched.output().removed, []);
  const slow = compare(t, { web: true, duration: 13 });
  assert.equal(slow.result.status, 1);
  assert.match(
    slow.output().gate.reasons.join(),
    /Significant duration regression: Main list owners/,
  );
});

test("the Web replay requires the approved baseline SHA and archived fixture bytes", async (t) => {
  for (const options of [{ baseline: "d".repeat(40) }, { changeFixture: true }]) {
    const { args } = comparisonFixture(t, { ...options, web: true });
    await assert.rejects(
      compareRenderReports(args),
      /Missing matched Web main-list replay or its fixture provenance/,
    );
  }
});

test("the Mobile Profile replay keeps the approved scenario and compares its timings", (t) => {
  const matched = compare(t, { profile: true });
  assert.equal(matched.result.status, 0, matched.result.stderr);
  assert.deepEqual(matched.output().added, []);
  assert.deepEqual(matched.output().removed, []);
  const slow = compare(t, { profile: true, duration: 13 });
  assert.equal(slow.result.status, 1);
  assert.match(
    slow.output().gate.reasons.join(),
    /Significant duration regression: actual Profile/,
  );
});

test("the Mobile Profile replay requires the historical commit and identical fixture", async (t) => {
  for (const options of [{ baseline: "d".repeat(40) }, { changeFixture: true }]) {
    const { args } = comparisonFixture(t, { ...options, profile: true });
    await assert.rejects(
      compareRenderReports(args),
      /Missing matched Mobile Profile replay or its fixture provenance/,
    );
  }
});
