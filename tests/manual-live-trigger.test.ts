import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { handleManualLiveTriggerWithDependencies } from "../lib/manual-live-trigger.ts";

const authorized = async () => ({
  authorized: true as const,
  actor: "production-operator",
  githubRunId: "123456",
  workflowSha: "abc123",
});

function request(body: unknown, authorization = "Bearer short-lived-oidc-token") {
  return new Request("https://example.com/api/admin/research/run", {
    method: "POST",
    headers: {
      authorization,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

test("an authorised acquisition invocation reuses the canonical scheduled handler", async () => {
  const calls: Array<{ request: Request; slot: string }> = [];
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "evening",
    stage: "acquisition",
    retryKey: "live-e2e-20260817-1904",
  }), {
    authorize: authorized,
    cronSecret: () => "internal-cron-secret",
    acquisition: async (canonicalRequest, slot) => {
      calls.push({ request: canonicalRequest, slot });
      return Response.json({ status: "intelligence_pending" });
    },
    logger: () => undefined,
  });

  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.slot, "evening");
  assert.equal(
    calls[0]?.request.url,
    "https://live-internal.invalid/api/cron/research/evening?retry=live-e2e-20260817-1904",
  );
  assert.equal(calls[0]?.request.headers.get("authorization"), "Bearer internal-cron-secret");
  assert.equal(calls[0]?.request.headers.get("x-alchemy-manual-trigger"), "github-actions-oidc");
});


test("the scheduled GitHub safety transport shares the canonical slot identity", async () => {
  let canonicalUrl = "";
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "morning",
    stage: "acquisition",
    retryKey: "github-scheduled",
  }), {
    authorize: authorized,
    cronSecret: () => "internal-cron-secret",
    acquisition: async (canonicalRequest) => {
      canonicalUrl = canonicalRequest.url;
      return Response.json({ status: "running" });
    },
    logger: () => undefined,
  });

  assert.equal(response.status, 200);
  assert.equal(canonicalUrl, "https://live-internal.invalid/api/cron/research/morning");
  assert.doesNotMatch(canonicalUrl, /[?&]retry=/);
});

test("an authorised intelligence invocation preserves the same retry identity", async () => {
  let canonicalUrl = "";
  let acquisitionCalled = false;
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "morning",
    stage: "intelligence",
    retryKey: "live-e2e-20260817-1904",
  }), {
    authorize: authorized,
    cronSecret: () => "internal-cron-secret",
    acquisition: async () => {
      acquisitionCalled = true;
      return Response.json({});
    },
    intelligence: async (canonicalRequest) => {
      canonicalUrl = canonicalRequest.url;
      return Response.json({ status: "completed", runId: "run-1" });
    },
    logger: () => undefined,
  });

  assert.equal(response.status, 200);
  assert.equal(acquisitionCalled, false);
  assert.match(canonicalUrl, /morning\?retry=live-e2e-20260817-1904$/);
});

test("an authorised maintenance invocation uses only the maintenance handler", async () => {
  let maintenanceCalled = false;
  let acquisitionCalled = false;
  let intelligenceCalled = false;
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "evening",
    stage: "maintenance",
    retryKey: "story-maintenance-1",
  }), {
    authorize: authorized,
    cronSecret: () => "internal-cron-secret",
    acquisition: async () => {
      acquisitionCalled = true;
      return Response.json({});
    },
    intelligence: async () => {
      intelligenceCalled = true;
      return Response.json({});
    },
    maintenance: async (canonicalRequest, slot) => {
      maintenanceCalled = true;
      assert.equal(slot, "evening");
      assert.match(canonicalRequest.url, /evening\?retry=story-maintenance-1$/);
      return Response.json({ status: "completed" });
    },
    logger: () => undefined,
  });

  assert.equal(response.status, 200);
  assert.equal(maintenanceCalled, true);
  assert.equal(acquisitionCalled, false);
  assert.equal(intelligenceCalled, false);
});

test("unauthorised public requests are rejected before credentials or handlers are used", async () => {
  let cronSecretRead = false;
  let handlerCalled = false;
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "evening",
    stage: "acquisition",
    retryKey: "live-e2e-20260817-1904",
  }, "Bearer attacker"), {
    authorize: async () => ({ authorized: false }),
    cronSecret: () => {
      cronSecretRead = true;
      return "must-not-be-read";
    },
    acquisition: async () => {
      handlerCalled = true;
      return Response.json({});
    },
  });

  assert.equal(response.status, 401);
  assert.equal(cronSecretRead, false);
  assert.equal(handlerCalled, false);
  assert.deepEqual(await response.json(), { error: "Unauthorized manual Live trigger." });
});

test("invalid retry identities are rejected without invoking the pipeline", async () => {
  let handlerCalled = false;
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "evening",
    stage: "acquisition",
    retryKey: "contains spaces",
  }), {
    authorize: authorized,
    cronSecret: () => "internal-cron-secret",
    acquisition: async () => {
      handlerCalled = true;
      return Response.json({});
    },
  });

  assert.equal(response.status, 400);
  assert.equal(handlerCalled, false);
});

test("responses and safe audit logs never contain either credential", async () => {
  const events: Array<Record<string, unknown>> = [];
  const response = await handleManualLiveTriggerWithDependencies(request({
    slot: "evening",
    stage: "acquisition",
    retryKey: "live-e2e-20260817-1904",
  }, "Bearer github-oidc-token"), {
    authorize: authorized,
    cronSecret: () => "internal-cron-secret",
    acquisition: async () => Response.json({ status: "intelligence_pending" }),
    logger: (event) => events.push(event),
  });
  const observable = JSON.stringify({ response: await response.json(), events });

  assert.doesNotMatch(observable, /github-oidc-token/);
  assert.doesNotMatch(observable, /internal-cron-secret/);
  assert.match(observable, /live-e2e-20260817-1904/);
});

test("the production route and workflow keep the canonical handlers and OIDC boundary explicit", () => {
  const route = readFileSync(new URL("../app/api/admin/research/run/route.ts", import.meta.url), "utf8");
  const handler = readFileSync(new URL("../lib/manual-live-trigger.ts", import.meta.url), "utf8");
  const workflow = readFileSync(new URL("../.github/workflows/run-live-research.yml", import.meta.url), "utf8");

  assert.match(route, /handleManualLiveTriggerWithDependencies/);
  assert.match(route, /handleScheduledResearchAcquisition/);
  assert.match(route, /handleScheduledResearchIntelligence/);
  assert.match(route, /handleManualStoryMaintenance/);
  assert.match(handler, /live-internal\.invalid\/api\/cron\/research/);
  assert.match(workflow, /id-token: write/);
  assert.match(workflow, /api\/admin\/research\/run/);
  assert.match(workflow, /- intelligence_only/);
  assert.match(workflow, /- story_maintenance/);
  assert.match(workflow, /env\.MODE == 'research' \|\| env\.MODE == 'intelligence_only'/);
  assert.match(workflow, /Run canonical intelligence only/);
  assert.match(workflow, /Run Story maintenance only/);
  assert.match(workflow, /stage:"maintenance"/);
  assert.match(workflow, /stage:"intelligence"/);
  assert.match(workflow, /if: \$\{\{ env\.MODE == 'research' \}\}[\s\S]*invoke_stage acquisition/);
  assert.match(workflow, /if: \$\{\{ env\.MODE == 'intelligence_only' \}\}[\s\S]*invoke_intelligence/);
  assert.doesNotMatch(
    workflow.match(/- name: Run canonical intelligence only[\s\S]*?- name: Run Dossier V2 production dry-run/)?.[0] ?? "",
    /invoke_stage acquisition/,
  );
  assert.doesNotMatch(
    workflow.match(/- name: Run Story maintenance only[\s\S]*?- name: Run Dossier V2 production dry-run/)?.[0] ?? "",
    /invoke_stage acquisition|invoke_intelligence/,
  );
  assert.doesNotMatch(workflow, /RESEARCH_UPDATE_TOKEN/);
  assert.doesNotMatch(workflow, /CRON_SECRET/);
});

test("manual X Wire recovery is authenticated and isolated from canonical research", async () => {
 const body={slot:"morning",stage:"x_wire_retry",retryKey:"x-wire-test-1"};
 let attempts=0;
 const forbidden=async()=>{throw Error("Unrelated research handler invoked");};
 const deps={authorize:authorized,cronSecret:()=>"internal-cron-secret",logger:()=>undefined,
  acquisition:forbidden,intelligence:forbidden,maintenance:forbidden,
  xWireRetry:async()=>{attempts++;return Response.json({status:"checked",attempted:1});}};
 assert.equal((await handleManualLiveTriggerWithDependencies(request(body),deps)).status,200);
 assert.equal((await handleManualLiveTriggerWithDependencies(request({...body,retryKey:"github-scheduled"}),deps)).status,400);
 assert.equal((await handleManualLiveTriggerWithDependencies(request(body),{...deps,authorize:async()=>({authorized:false as const})})).status,401);
 assert.equal(attempts,1);
 const route=readFileSync(new URL("../app/api/admin/research/run/route.ts",import.meta.url),"utf8");
 assert.match(route,/getXWireDurable\(\{retryOnly:true\}\)/);
 assert.match(route,/scheduledSourceOnlyEnabled\(process\.env\)/);
 const workflow=readFileSync(new URL("../.github/workflows/run-live-research.yml",import.meta.url),"utf8");
 assert.match(workflow,/github\.event_name == 'workflow_dispatch' && env\.MODE == 'x_wire_retry'/);
 assert.match(workflow,/stage:"x_wire_retry"/);
});
