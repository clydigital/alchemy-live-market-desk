import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pingProviderAcceptance} from "../lib/provider-acceptance-heartbeat.ts";

const fake = "https://hc-ping.com/00000000-0000-4000-8000-000000000000";
test("only the configured Healthchecks UUID endpoint can receive an empty POST",async()=>{
  let calls=0;
  const mock=async(input:RequestInfo|URL,init?:RequestInit)=>{
    calls++;
    assert.equal(String(input),fake);
    assert.equal(init?.method,"POST");
    assert.equal(init?.body,undefined);
    assert.equal(init?.redirect,"error");
    assert.ok(init?.signal);
    return new Response("",{status:200});
  };
  assert.equal(await pingProviderAcceptance(undefined,mock),"unconfigured");
  assert.equal(await pingProviderAcceptance("https://example.com/",mock),"invalid");
  assert.equal(await pingProviderAcceptance(fake+"/fail",mock),"invalid");
  assert.equal(await pingProviderAcceptance(fake,mock),"sent");
  assert.equal(calls,1);
});
test("heartbeat failure is nonfatal and exposes no URL or secret",async()=>{
  assert.equal(await pingProviderAcceptance(fake,async()=>new Response("",{status:503})),"failed");
  assert.equal(await pingProviderAcceptance(fake,async()=>{throw new Error("network failure")}),"failed");
});
test("existing provider cron authenticates before heartbeat and preserves readiness response",()=>{
  const route=readFileSync(new URL("../app/api/cron/provider-acceptance/route.ts",import.meta.url),"utf8");
  assert.ok(route.indexOf('return Response.json({ error: "Unauthorized" }')<route.indexOf("await pingProviderAcceptance"));
  assert.ok(route.indexOf("const receipt = providerAcceptanceReceipt")<route.indexOf("await pingProviderAcceptance"));
  assert.match(route,/status: ready \? 200 : 502/);
  assert.match(route,/status:heartbeat,providerReady:ready/);
});
