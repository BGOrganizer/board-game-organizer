import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";

const pr = parse(readFileSync(".github/workflows/pr-ci.yml", "utf8"));
const watchdog = parse(readFileSync(".github/workflows/pr-ci-fail-fast.yml", "utf8"));
const cleanup = parse(readFileSync(".github/workflows/pr-ci-cleanup.yml", "utf8"));
const jobs = pr.jobs;
const quality = [
  "commitlint",
  "lint",
  "typecheck",
  "unit-tests",
  "integration-tests",
  "native-tooling",
  "build-api",
];
const step = (job, name) => jobs[job].steps.find((item) => item.name === name);

test("one application workflow routes branch/PR events and overlaps checks after context resolution", () => {
  assert.equal(existsSync(".github/workflows/branch-ci.yml"), false);
  assert.deepEqual(pr.on.push["branches-ignore"], ["main"]);
  assert.deepEqual(pr.on.pull_request.branches, ["main"]);
  assert.equal(pr.concurrency["cancel-in-progress"], true);
  assert.deepEqual(pr.permissions, { contents: "read", actions: "read" });
  assert(pr.concurrency.group.includes("github.event_name"));
  for (const name of [...quality, "build-web"]) {
    assert.deepEqual(jobs[name].needs, ["context"], `${name} waits only for routing`);
  }
  for (const name of [
    "commitlint",
    "lint",
    "typecheck",
    "unit-tests",
    "integration-tests",
    "native-tooling",
  ])
    assert(jobs[name].if.includes("'branch'"), name);
  for (const name of ["build-api", "build-web"]) assert(!jobs[name].if.includes("'branch'"), name);
  for (const name of ["deploy-preview-api", "deploy-development-api"]) {
    for (const gate of quality)
      assert.ok(jobs[name].needs.includes(gate), `${name} must await ${gate}`);
  }
  assert.ok(jobs["deploy-preview-web"].needs.includes("build-web"));
});

test("APK builds overlap but embed separate isolated and development Preview URLs", () => {
  assert.ok(jobs["build-mobile-internal"].needs.includes("select-preview"));
  assert.deepEqual(jobs["build-mobile-development"].needs, ["context", "select-development"]);
  assert.equal(
    step("build-mobile-internal", "🏗️ Build APK (eas build --local, internal profile)").with[
      "api-url"
    ],
    `\${{ needs.select-preview.outputs.api-client-url }}`,
  );
  assert.equal(
    step("build-mobile-development", "🏗️ Build internal APK against development Preview").with[
      "api-url"
    ],
    `\${{ needs.select-development.outputs.api-client-url }}`,
  );
  assert.ok(jobs["e2e-maestro"].needs.includes("build-mobile-internal"));
  assert.ok(!jobs["e2e-maestro"].needs.includes("build-mobile-development"));
  for (const name of ["e2e-maestro", "e2e-playwright"]) {
    assert.ok(!jobs[name].needs.includes("deploy-development-api"));
  }
  for (const gate of [
    "e2e-maestro",
    "e2e-playwright",
    "cleanup-e2e-user",
    "cleanup-e2e-db",
    "build-mobile-development",
  ]) {
    assert.equal(jobs["draft-release"].needs.includes(gate), gate === "build-mobile-development");
  }
  assert(jobs["draft-release"].needs.includes("select-development"));
  assert.equal(
    step("deploy-development-web", "🚀 Deploy Web against Development API").with["ci-db-name"],
    undefined,
  );
  assert.match(
    step("deploy-development-web", "🚀 Deploy Web against Development API").with["extra-env"],
    /NEXT_PUBLIC_API_URL=\$\{\{ needs\.deploy-development-api\.outputs\.url \}\}/,
  );
});

test("Development web reaches its attested API before APK publication activates an alias", () => {
  const web = jobs["deploy-development-web"];
  assert.deepEqual(web.needs, ["context", "build-web", "deploy-development-api"]);
  const overrides = step("deploy-development-web", "🚀 Deploy Web against Development API")
    .with["extra-env"].trim()
    .split("\n");
  assert.deepEqual(overrides, [
    `NEXT_PUBLIC_API_URL=\${{ needs.deploy-development-api.outputs.url }}`,
    `NEXT_PUBLIC_VERCEL_PROTECTION_BYPASS=\${{ secrets.VERCEL_PROTECTION_BYPASS }}`,
  ]);
  const prerequisites = new Set();
  const visit = (id) => {
    if (prerequisites.has(id)) return;
    prerequisites.add(id);
    for (const dependency of jobs[id].needs ?? []) visit(dependency);
  };
  visit("deploy-development-web");
  for (const gate of [...quality, "build-web"]) assert(prerequisites.has(gate), gate);
  for (const independent of ["build-mobile-development", "draft-release", "build-mobile-internal"])
    assert(!prerequisites.has(independent), independent);
  assert(
    jobs["deploy-development-api"].steps.some(
      (item) => item.name === "🔒 Attest non-CI development database",
    ),
  );
});

test("Site builds gate branch and PR checks, while deployments follow their own environments", () => {
  const main = parse(readFileSync(".github/workflows/main-ci.yml", "utf8")).jobs;
  assert.deepEqual(jobs["build-site"].needs, ["context"]);
  assert.match(jobs["build-site"].if, /mode == 'branch'.*mode == 'pr'/);
  assert(jobs.ready.needs.includes("build-site"));
  assert.match(jobs.ready.steps.at(-1).env.CI_RESULTS, /needs\.build-site\.result/);
  for (const workflow of [jobs, main]) {
    const build = workflow["build-site"];
    assert.equal(build.environment, undefined);
    assert.deepEqual(
      build.steps.filter((item) => item.run).map((item) => item.run),
      ["bun run --filter site test:coverage", "bun run --filter site build"],
    );
  }

  const preview = jobs["deploy-development-site"];
  assert.deepEqual(preview.needs, ["context", "build-site", "deploy-development-web"]);
  assert.match(preview.if, /mode == 'pr'.*trusted == 'true'.*deploy-development-web.outputs.ready/);
  assert.equal(preview.environment, "development");
  assert.deepEqual(preview.permissions, { contents: "read", "pull-requests": "write" });
  assert(!jobs.ready.needs.includes("deploy-development-site"));
  assert(!jobs["draft-release"].needs.includes("deploy-development-site"));

  const production = main["deploy-production-site"];
  assert.deepEqual(production.needs, ["quality", "build-site", "check-vercel"]);
  assert.equal(production.environment, "production");
  assert.deepEqual(production.permissions, { contents: "read", statuses: "write" });
  assert(!main["publish-release"].needs.includes("deploy-production-site"));

  const previewConfig = preview.steps.find(({ id }) => id === "deploy").with;
  const productionConfig = production.steps.find(({ id }) => id === "deploy").with;
  for (const config of [previewConfig, productionConfig]) {
    assert.equal(config["app-path"], "apps/site");
    assert.equal(config["vercel-project-id"], `\${{ secrets.VERCEL_SITE_PROJECT_ID }}`);
  }
  assert.equal(previewConfig["vercel-environment"], "preview");
  assert.equal(previewConfig.production, "false");
  assert.equal(
    previewConfig["extra-env"],
    `NEXT_PUBLIC_BGO_WEB_ORIGIN=\${{ needs.deploy-development-web.outputs.url }}`,
  );
  assert.equal(productionConfig["vercel-environment"], "production");
  assert.equal(productionConfig.production, "true");
  assert.equal(
    productionConfig["extra-env"],
    "NEXT_PUBLIC_BGO_WEB_ORIGIN=https://app.board-game-organizer.com",
  );
});

test("PR E2E hooks remain explicitly disabled; approved Main/manual E2E workflows are retired", () => {
  const native = jobs["e2e-maestro"];
  assert.equal(pr.env.BGO_PR_E2E_ENABLED, "false");
  assert.match(native.if, /e2e-enabled == 'true'/);
  assert(native.steps.length > 0);
  assert(native.steps.some((item) => item.with?.flow === "13-event-draft"));
  assert(native.steps.some((item) => item.with?.phase === "verify"));
  assert.match(jobs["cleanup-e2e-user"].if, /^always\(\).*mode == 'pr'/);
  const browser = jobs["e2e-playwright"];
  assert.match(browser.if, /e2e-enabled == 'true'/);
  assert(browser.steps.some((item) => item.run === "bun run test:e2e"));
  const main = parse(readFileSync(".github/workflows/main-ci.yml", "utf8"));
  assert.equal(main.jobs["e2e-playwright"], undefined);
  assert.equal(main.jobs["e2e-maestro"], undefined);
  assert.equal(existsSync(".github/workflows/mobile-e2e.yml"), false);
});

test("Development publication ignores Internal results but requires every common/Development gate", () => {
  const release = jobs["draft-release"];
  const expression = release.if
    .replace(/^\$\{\{\s*|\s*\}\}$/g, "")
    .replace(/needs\.([\w-]+)\.result/g, (_, key) => `results["${key}"]`)
    .replaceAll("needs.context.outputs.mode", "mode")
    .replaceAll("needs.context.outputs.trusted", "trusted");
  const success = Object.fromEntries(release.needs.map((name) => [name, "success"]));
  const allowed = (results, cancelled = false, mode = "pr", trusted = "true") =>
    runInNewContext(expression, {
      results,
      mode,
      trusted,
      cancelled: () => cancelled,
    });
  assert.equal(allowed(success), true);
  assert.equal(allowed(success, true), false);
  assert.equal(allowed(success, false, "branch"), false);
  assert.equal(allowed(success, false, "pr", "false"), false);
  for (const gate of release.needs)
    for (const result of ["failure", "cancelled", "skipped", undefined])
      assert.equal(allowed({ ...success, [gate]: result }), false, `${gate}: ${result}`);
  for (const gate of [
    "e2e-maestro",
    "e2e-playwright",
    "build-mobile-internal",
    "deploy-preview-api",
    "deploy-preview-web",
    "deploy-development-api",
    "deploy-development-web",
    "deploy-netlify-development-api",
    "deploy-netlify-development-web",
    "cleanup-e2e-user",
    "cleanup-e2e-db",
  ])
    for (const result of ["failure", "cancelled", "skipped", "success"])
      assert.equal(allowed({ ...success, [gate]: result }), true, `${gate}: ${result}`);
  assert(!jobs.ready.needs.some((name) => /development|draft-release/.test(name)));
  for (const gate of [
    "e2e-maestro",
    "e2e-playwright",
    "build-mobile-internal",
    "cleanup-e2e-user",
    "cleanup-e2e-db",
  ])
    assert(jobs.ready.needs.includes(gate));
  const ready = jobs.ready.if
    .replaceAll("github.event_name", "event")
    .replaceAll("needs.context.outputs.mode", "mode");
  assert.equal(
    runInNewContext(ready, { event: "pull_request", mode: undefined, always: () => true }),
    true,
  );
  assert.equal(
    runInNewContext(ready, { event: "push", mode: "routed", always: () => true }),
    false,
  );
  const env = jobs.ready.steps.find((step) => step.env?.CI_RESULTS).env;
  assert(!env.CI_RESULTS.includes("toJSON(needs)"));
  assert(!env.CI_RESULTS.includes("outputs.user"));
});

test("intentional E2E skips cannot race fixture mirroring or CI API consumers with cleanup", () => {
  assert(jobs["cleanup-e2e-user"].needs.includes("sync-e2e-users"));
  for (const consumer of ["cleanup-e2e-user", "build-mobile-internal", "initialize-preview"]) {
    assert(jobs["cleanup-e2e-db"].needs.includes(consumer), consumer);
  }
});

test("parallel web and native acceptance use separate mirrored user pairs, BGG fixtures and complete cleanup", () => {
  const provision = jobs.provision;
  const calls = provision.steps.filter(
    (item) => item.uses === "./.github/actions/provision-e2e-user",
  );
  assert.deepEqual(
    calls.map((item) => item.id),
    ["provision", "native"],
  );
  for (const field of [
    "username",
    "email",
    "password",
    "user_id",
    "username_2",
    "email_2",
    "phone_2",
    "password_2",
    "user_id_2",
  ]) {
    assert.equal(provision.outputs[`native_${field}`], `\${{ steps.native.outputs.${field} }}`);
  }
  const native = jobs["e2e-maestro"].env;
  for (const [name, field] of [
    ["E2E_USERNAME", "username"],
    ["E2E_EMAIL", "email"],
    ["E2E_PASSWORD", "password"],
    ["E2E_TARGET_EMAIL", "email_2"],
    ["E2E_TARGET_USERNAME", "username_2"],
    ["E2E_TARGET_PASSWORD", "password_2"],
    ["E2E_TARGET_PHONE", "phone_2"],
  ])
    assert.equal(native[name], `\${{ needs.provision.outputs.native_${field} }}`);
  assert.doesNotMatch(JSON.stringify(native), /needs\.provision\.outputs\.(?!native_)/);
  const browser = jobs["e2e-playwright"].steps.find((item) => item.env?.E2E_EMAIL);
  assert.equal(browser.env.E2E_EMAIL, `\${{ needs.provision.outputs.email }}`);
  assert.equal(browser.env.E2E_EMAIL_2, `\${{ needs.provision.outputs.email_2 }}`);
  const sync = jobs["sync-e2e-users"].steps.find((item) => item.env?.USER_ID);
  assert.equal(sync.env.NATIVE_USER_ID, "${{ needs.provision.outputs.native_user_id }}");
  assert.equal(sync.env.NATIVE_USER_ID_2, "${{ needs.provision.outputs.native_user_id_2 }}");
  assert.doesNotMatch(sync.run, /\$\{\{/);
  assert(sync.run.includes('for actor in "$USER_ID" "$NATIVE_USER_ID"'));
  assert(sync.run.includes("set -euo pipefail"));
  const cleanupUsers = jobs["cleanup-e2e-user"].steps.find((item) => item.env?.USER_ID);
  assert.equal(cleanupUsers.env.NATIVE_USER_ID, `\${{ needs.provision.outputs.native_user_id }}`);
  assert.equal(
    cleanupUsers.env.NATIVE_USER_ID_2,
    `\${{ needs.provision.outputs.native_user_id_2 }}`,
  );
  assert(
    cleanupUsers.run.includes('"$USER_ID" "$USER_ID_2" "$NATIVE_USER_ID" "$NATIVE_USER_ID_2"'),
  );
});

test("PR publishes the verified development APK to EAS and keeps GitHub and Telegram links", () => {
  const steps = jobs["draft-release"].steps;
  const upload = steps.find((item) => item.id === "eas");
  const publish = steps.find((item) => item.uses === "./.github/actions/publish-draft-release");
  const notify = step("draft-release", "📤 Send Telegram notification");
  assert.ok(
    steps.indexOf(upload) >
      steps.indexOf(step("draft-release", "🔒 Verify APK development API URL")),
  );
  assert.ok(steps.indexOf(publish) > steps.indexOf(upload));
  assert.equal(upload.env.EXPO_TOKEN, `\${{ secrets.EXPO_TOKEN }}`);
  assert.equal(upload.env.APK_PATH, `\${{ steps.meta.outputs.apk-path }}`);
  assert.match(upload.run, /node .*eas-upload\.mjs "\$GITHUB_WORKSPACE\/\$APK_PATH"/);
  assert.equal(publish.with["eas-build-url"], `\${{ steps.eas.outputs.url }}`);
  assert.equal(publish.with["apk-path"], `\${{ steps.meta.outputs.apk-path }}`);
  assert.equal(notify.with["release-url"], `\${{ steps.draft.outputs.release_url }}`);
  assert.equal(notify.with["apk-url"], `\${{ steps.draft.outputs.apk_url }}`);
  assert.equal(notify.with["pr-number"], `\${{ github.event.pull_request.number }}`);
  assert.equal(notify.with["api-url"], undefined);
  assert.equal(publish.with["source-sha"], `\${{ github.sha }}`);
  const action = parse(readFileSync(".github/actions/publish-draft-release/action.yml", "utf8"));
  assert.equal(action.inputs["eas-build-url"].required, false);
  assert.equal(action.inputs["eas-build-url"].default, "");
  assert.match(publish.with["package-mcp"], /BGO_MCP_GATEWAY_PR_NUMBER.*pull_request\.number/);
  assert.equal(action.runs.steps[0].env.PACKAGE_MCP, `\${{ inputs.package-mcp }}`);
  assert.match(action.runs.steps[0].run, /publish-pr-draft\.mjs/);
  assert.equal(
    publish.with["web-preview-url"],
    `\${{ needs.select-development.outputs.web-client-url }}`,
  );
  assert(steps.some((step) => step.name === "🔒 Verify current head before Telegram"));
});

test("watchdog waits for all test suites before cancelling shared failures; independent cleanup survives cancellation", () => {
  assert(watchdog.on.workflow_run.workflows.includes(pr.name));
  assert.deepEqual(watchdog.on.workflow_run.types, ["in_progress"]);
  assert.equal(watchdog.permissions.actions, "write");
  assert.equal(watchdog.jobs["cancel-failed-run"].steps[0].uses, "actions/checkout@v4");
  assert.match(watchdog.jobs["cancel-failed-run"].steps.at(-1).run, /ci-fail-fast\.mjs/);
  const controller = readFileSync(".github/scripts/ci-fail-fast.mjs", "utf8");
  assert.match(controller, /allTestJobsCompleted\(jobs\) && sharedQualityFailed\(jobs\)/);
  assert.match(controller, /api\("\/cancel", "POST"\)/);
  assert(cleanup.on.workflow_run.workflows.includes(pr.name));
  assert.deepEqual(cleanup.on.workflow_run.types, ["completed"]);
  assert.match(cleanup.jobs.cleanup.if, /conclusion != 'success'/);
  assert.match(cleanup.jobs.cleanup.steps.find((step) => step.run)?.run, /cleanup-pr-e2e\.sh/);
  assert.equal(cleanup.jobs.cleanup.environment, "development");
  const steps = jobs["initialize-preview"].steps.map((item) => item.name);
  assert.equal(
    step("initialize-preview", "Preserve URL for cancellation cleanup").with.name,
    `ci-api-url-\${{ github.run_attempt }}`,
  );
  assert.ok(
    steps.indexOf("Preserve URL for cancellation cleanup") <
      steps.indexOf("Attest and seed only the selected CI database"),
  );
  assert.ok(
    steps.indexOf("Record isolated API ownership for recovery") <
      steps.indexOf("Preserve URL for cancellation cleanup"),
  );
  const script = readFileSync(".github/scripts/cleanup-pr-e2e.sh", "utf8");
  assert.match(script, /E2E_RUN_KEY/);
  assert.match(readFileSync(".github/scripts/cleanup-e2e-clerk-users.mjs", "utf8"), /runKey/);
  assert.match(script, /\.projectId == \$project/);
  assert.match(script, /\.databaseName == \$db/);
  assert.match(script, /bgo_ci_\$\{RUN_ID\}_\$\{ATTEMPT\}/);
});

test("PR deployment, auth, build and publication secrets use the development GitHub environment", () => {
  const consumers = Object.entries(jobs).filter(([, job]) =>
    /secrets\.(?:CLERK_SECRET_KEY|EXPO_TOKEN|VERCEL_TOKEN|NETLIFY_AUTH_TOKEN|RELEASE_PAT|TELEGRAM_BOT_TOKEN)\s*}}/.test(
      JSON.stringify(job),
    ),
  );
  assert(consumers.some(([name]) => name === "check-vercel"));
  assert(consumers.some(([name]) => name === "initialize-preview"));
  assert(consumers.some(([name]) => name === "deploy-development-mcp-gateway"));
  assert(consumers.some(([name]) => name === "deploy-netlify-development-api"));
  for (const [name, job] of consumers) {
    if (job.uses === "./.github/workflows/netlify-deploy.yml") {
      assert.equal(job.with.target, "development", name);
    } else {
      assert.equal(job.environment, "development", name);
    }
  }
});

function runWebhookAlias(options = {}) {
  const alias = step("deploy-preview-api", "🔗 Point Clerk webhook alias to preview");
  const script = alias.run.match(/node <<'NODE'\n([\s\S]*?)\nNODE/)[1];
  const env = {
    GIT_BRANCH: "feat/social-api-refactor",
    GITHUB_SHA: "a".repeat(40),
    PREVIEW_URL: "https://api-test.vercel.app",
    VERCEL_ORG_ID: "team_test",
    VERCEL_PROJECT_ID: "prj_test",
    VERCEL_TOKEN: "private-test-token",
    WEBHOOK_ALIAS: "clerk-preview-api.board-game-organizer.com",
    ...options.env,
  };
  let binding = {
    name: env.WEBHOOK_ALIAS,
    verified: true,
    gitBranch: env.GIT_BRANCH,
    ...options.binding,
  };
  const deployment = {
    id: "dpl_test",
    url: "api-test.vercel.app",
    projectId: env.VERCEL_PROJECT_ID,
    readyState: "READY",
    target: null,
    meta: { githubCommitRef: env.GIT_BRANCH, githubCommitSha: env.GITHUB_SHA },
    ...options.deployment,
  };
  const calls = [];
  let error;
  try {
    runInNewContext(script, {
      URL,
      process: { env },
      require: (name) => {
        assert.equal(name, "node:child_process");
        return {
          execFileSync(command, args) {
            assert.equal(command, "vercel");
            calls.push(Array.from(args));
            if (options.fail === args[0]) throw new Error(`Failure with ${env.VERCEL_TOKEN}`);
            if (args.includes("--method=PATCH")) {
              if (options.patchFails) throw new Error(`Branch not found: ${env.VERCEL_TOKEN}`);
              binding = { ...binding, gitBranch: env.GIT_BRANCH, ...options.afterPatch };
              return "";
            }
            assert.equal(args[0], "api");
            if (args[1].startsWith("/v13/deployments/")) return JSON.stringify(deployment);
            if (args.includes("--method=POST")) {
              if (options.aliasFails) throw new Error(`Alias failed: ${env.VERCEL_TOKEN}`);
              return JSON.stringify({ alias: env.WEBHOOK_ALIAS, ...options.alias });
            }
            return JSON.stringify(binding);
          },
        };
      },
    });
  } catch (caught) {
    error = caught;
  }
  return { calls, error };
}

test("verified webhook binding is reused without a redundant Git-provider PATCH", () => {
  const result = runWebhookAlias({ patchFails: true });
  assert.equal(result.error, undefined);
  assert.deepEqual(
    result.calls.map((args) => args[1]),
    [
      "/v9/projects/prj_test/domains/clerk-preview-api.board-game-organizer.com?teamId=team_test",
      "/v13/deployments/api-test.vercel.app?teamId=team_test",
      "/v2/deployments/dpl_test/aliases?teamId=team_test",
    ],
  );
  assert.ok(result.calls[2].includes("--method=POST"));
  assert.ok(
    result.calls[2].includes("--raw-field=alias=clerk-preview-api.board-game-organizer.com"),
  );
});

test("changed webhook binding is patched, reread and verified before alias assignment", () => {
  const result = runWebhookAlias({ binding: { gitBranch: "old-preview-branch" } });
  assert.equal(result.error, undefined);
  assert.equal(result.calls.length, 5);
  assert.ok(result.calls[1].includes("--method=PATCH"));
  assert.ok(result.calls[1].includes("--raw-field=gitBranch=feat/social-api-refactor"));
  assert.equal(result.calls[2][1], result.calls[0][1]);
  assert.ok(result.calls[4].includes("--method=POST"));
});

test("webhook alias rejects production, missing inputs and unverified or unexpected bindings", () => {
  for (const env of [
    { GIT_BRANCH: "" },
    { GIT_BRANCH: "main" },
    { GITHUB_SHA: "invalid" },
    { PREVIEW_URL: "" },
    { PREVIEW_URL: "https://api-test.vercel.app.example.com" },
    { VERCEL_ORG_ID: "" },
    { VERCEL_PROJECT_ID: "" },
    { VERCEL_TOKEN: "" },
    { WEBHOOK_ALIAS: "production.example.com" },
  ]) {
    const result = runWebhookAlias({ env });
    assert.match(result.error.message, /non-production branch/);
    assert.equal(result.calls.length, 0);
  }
  for (const options of [
    { binding: { name: "another.example.com" } },
    { binding: { verified: false } },
    { binding: { gitBranch: "old" }, afterPatch: { gitBranch: "old" } },
    { binding: { gitBranch: "old" }, afterPatch: { verified: false } },
    { binding: { gitBranch: "old" }, patchFails: true },
    { deployment: { url: "different.vercel.app" } },
    { deployment: { readyState: "ERROR" } },
    { deployment: { projectId: "prj_different" } },
    { deployment: { target: "production" } },
    { deployment: { meta: { githubCommitRef: "other" } } },
    {
      deployment: {
        meta: { githubCommitRef: "feat/social-api-refactor", githubCommitSha: "b".repeat(40) },
      },
    },
    { deployment: { id: "invalid" } },
    { fail: "api" },
  ]) {
    const result = runWebhookAlias(options);
    assert.ok(result.error);
    assert.ok(!result.calls.some((args) => args.includes("--method=POST")));
    assert.ok(!result.error.message.includes("private-test-token"));
  }
  const failedAlias = runWebhookAlias({ aliasFails: true });
  assert.match(failedAlias.error.message, /Vercel webhook alias command failed/);
  assert.ok(!failedAlias.error.message.includes("private-test-token"));
  assert.match(
    runWebhookAlias({ alias: { alias: "different.example.com" } }).error.message,
    /did not confirm/,
  );
});

test("selected PR deployments can build APKs and publish after the alternate provider fails", () => {
  // A successful selection can still have a failed ancestor. Require direct results explicitly.
  for (const id of [
    "initialize-preview",
    "provision",
    "sync-e2e-users",
    "e2e-maestro",
    "e2e-playwright",
    "build-mobile-internal",
    "build-mobile-development",
  ]) {
    assert.match(jobs[id].if, /!cancelled\(\)/, id);
    assert.doesNotMatch(jobs[id].if, /\bsuccess\(\)/, id);
    for (const dep of jobs[id].needs) {
      assert(jobs[id].if.includes(`needs.${dep}.result == 'success'`), `${id} must require ${dep}`);
    }
  }
  const publication = jobs["draft-release"].if;
  assert.match(publication, /!cancelled\(\)/);
  assert.doesNotMatch(publication, /\bsuccess\(\)/);
  for (const dependency of jobs["draft-release"].needs) {
    assert(publication.includes(`needs.${dependency}.result == 'success'`));
  }
});
