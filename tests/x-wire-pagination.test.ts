import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { X_WIRE_PROVIDER_PAGE_SIZE, parseFxTimeline, xWireRequestWindow, xWireRecoveryAnchor, xWireFreshCheckComplete, xWireNeedsRetry, X_WIRE_HISTORICAL_GAP_ERROR, xWireSearchFallbackUrl, xWireCompletionCheckpoint } from "../lib/x-wire-pagination.ts";
import { blueDeskHostAccess } from "../lib/blue-desk-host.ts";

const now="2026-10-23T06:00:00.000Z";
function sample(patch:Record<string,unknown>={}) {
  return { type:"status", id:"2113177723749420001", author:{screen_name:"HFI_Research"},
    text:"Attributed oil-market commentary",created_at:"2026-10-23T05:20:00Z",
    media:{photos:[{url:"https://pbs.twimg.com/media/abc.jpg"}]},...patch };
}
test("does not advance a full-coverage checkpoint while a page cursor remains",()=>{
  const s=xWireRequestWindow(now,"2026-10-22T06:00:00Z","opaque+next","2026-10-22T04:30:00Z");
  assert.equal(s.resumed,true);
  assert.equal(s.cursor,"opaque+next");
  assert.equal(s.startAt,"2026-10-22T04:30:00.000Z");
  const gap=xWireRequestWindow(now,"2026-10-18T06:00:00Z",null,null);
  assert.equal(gap.gap,true);
  assert.equal(gap.startAt,"2026-10-20T06:00:00.000Z");
});
test("normal 150-minute first window and 30-minute overlap recover an incomplete 24h gap",()=>{
  const first=xWireRequestWindow(now,null,null,null);
  assert.equal(first.startAt,"2026-10-23T03:30:00.000Z");
  const missed=xWireRequestWindow(now,"2026-10-22T06:00:00Z",null,null);
  assert.equal(missed.startAt,"2026-10-22T05:30:00.000Z");
});
test("page retains attributed post, exact original URL and media provenance",()=>{
  const p=parseFxTimeline({code:200,results:[sample()],cursor:{bottom:"endopaque"}},
    "HFI_Research","2026-10-23T03:30:00Z",now);
  assert.equal(p.posts.length,1);
  assert.equal(p.posts[0].url,"https://x.com/HFI_Research/status/2113177723749420001");
  assert.equal(p.posts[0].images.length,1);
  assert.equal(p.posts[0].attribution,"THIRD_PARTY_ONLY");
  assert.equal(p.nextCursor,"endopaque");
});
test("rejects spoofed author, undated post, malformed envelope and future claims",()=>{
  const p=parseFxTimeline({code:200,results:[
    sample({author:{screen_name:"other"}}),
    sample({created_at:"bad",created_timestamp:null}),
    sample({created_at:"2030-01-01T00:00:00Z"}),
    sample({id:"2113177723749420002"}),
  ],cursor:{bottom:null}},"HFI_Research","2026-10-23T03:30:00Z",now);
  assert.equal(p.posts.length,1);assert.equal(p.malformed,3);
  assert.throws(()=>parseFxTimeline({code:500,results:[]},"HFI_Research",now,now));
});
test("raw queue is protected on Bluebelly and owner hosts and never touches canonical research paths",()=>{
  assert.equal(blueDeskHostAccess("/owner/x-wire","bluebelly-desk.vercel.app"),"private");
  assert.equal(blueDeskHostAccess("/owner/x-wire/","bluebelly-desk.vercel.app"),"blocked");
  assert.equal(blueDeskHostAccess("/owner/x-wire","alchemy-blue-desk.vercel.app"),"blocked");
  assert.equal(blueDeskHostAccess("/owner/x-wire","alchemy-live-market-desk.vercel.app"),"private");
  const sql=readFileSync(new URL("../supabase/migrations/20261023230000_x_wire_durable_intake.sql",import.meta.url),"utf8");
  assert.match(sql,/enable row level security/g);
  assert.match(sql,/revoke all on table public\.x_wire_accounts,public\.x_wire_posts from public,anon,authenticated/);
  assert.match(sql,/on conflict \(handle\) do nothing/);
  assert.match(sql,/claim_x_wire_account/);
  const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
  assert.match(source,/lease_token/);
  assert.match(source,/ignoreDuplicates:true/);
  assert.match(source,/page_cursor:cursor/);
  assert.doesNotMatch(source,/story_thesis_versions|collect_evidence|Notion/);
});

test("excluded account is rejected even when provider rows are passed directly",()=>{
  const restored=parseFxTimeline({code:200,results:[sample({author:{screen_name:"zerohedge"}})]},
    "zerohedge","2026-10-23T03:30:00Z",now);
  assert.equal(restored.posts[0].handle,"zerohedge");
  const quote=sample({quote:{id:"2113177723749420101",author:{screen_name:"zerohedge"}}});
  const clean=parseFxTimeline({code:200,results:[quote]},"HFI_Research","2026-10-23T03:30:00Z",now);
  assert.equal(clean.posts.length,1);
  assert.equal(clean.posts[0].quoteUrl,"https://x.com/zerohedge/status/2113177723749420101");
  const db=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
  const migration=readFileSync(new URL("../supabase/migrations/20261026124200_x_wire_zerohedge_exclusion.sql",import.meta.url),"utf8");
  assert.match(db,/if\(isExcludedXWireHandle\(handle\)\)return/);
  assert.doesNotMatch(db,/\.not\("handle","ilike","zerohedge"\)/);
  assert.match(db,/\.not\("handle","ilike","gordianknotdev"\)/);
  assert.match(migration,/lower\(handle\) = 'zerohedge'/);
  assert.match(migration,/lower\(a\.handle\) <> 'zerohedge'/);
  assert.match(migration,/intake_status = 'rejected'/);
});



test("recoverable incomplete history anchors retry, expired history does not monopolise new scans",()=>{
 assert.equal(xWireRecoveryAnchor(now,null,"2026-10-23T01:00:00Z"),"2026-10-23T01:00:00.000Z");
 assert.equal(xWireRecoveryAnchor(now,"2026-10-23T04:00:00Z","2026-10-23T02:00:00Z"),"2026-10-23T02:00:00.000Z");
 assert.equal(xWireRecoveryAnchor(now,"2026-10-23T04:00:00Z","2026-10-19T00:00:00Z"),"2026-10-23T04:00:00Z");
 assert.equal(xWireRecoveryAnchor(now,null,"not-a-timestamp"),null);
});
test("strict lookback exhaustion succeeds before an unnecessary provider cursor call",()=>{
 const page=parseFxTimeline({code:200,results:[
  sample({id:"2113177723749420002"}),
  sample({id:"2113177723749420003",created_at:"2026-10-23T03:20:00Z"})
 ],cursor:{bottom:"may-404"}},
 "HFI_Research","2026-10-23T03:30:00Z",now);
 assert.equal(page.reachedWindowStart,true);
 assert.equal(page.posts.length,1);
 assert.equal(page.nextCursor,"may-404");
});


test("reposts are excluded without poisoning chronological proof from valid original statuses",()=>{
 const originalRecent=sample({id:"2113177723749420101",created_at:"2026-10-23T05:20:00Z"});
 const reshareOfOldPost=sample({id:"2113177723749420102",created_at:"2026-10-12T08:00:00Z",
  reposted_by:{screen_name:"HFI_Research"}});
 const originalOld=sample({id:"2113177723749420103",created_at:"2026-10-23T03:20:00Z"});
 const page=(items:unknown[])=>parseFxTimeline({code:200,results:items,
  cursor:{bottom:"provider-next"}},"HFI_Research","2026-10-23T03:30:00Z",now);
 const covered=page([originalRecent,reshareOfOldPost,originalOld]);
 assert.equal(covered.reachedWindowStart,true);
 assert.deepEqual(covered.posts.map(x=>x.id),["2113177723749420101"]);
 assert.equal(page([originalRecent,reshareOfOldPost]).reachedWindowStart,false);
});

test("small upstream timestamp inversions are tolerated, large pinned jumps are not",()=>{
 const recent=sample({id:"2113177723749420002",created_at:"2026-10-23T05:20:00Z"});
 const old=sample({id:"2113177723749420003",created_at:"2026-10-23T03:20:00Z"});
 const swapped=sample({id:"2113177723749420004",created_at:"2026-10-23T03:20:30Z"});
 const fakePinned=sample({id:"2113177723749420005",created_at:"2026-10-23T04:40:00Z"});
 const page=(rows:unknown[])=>parseFxTimeline({code:200,results:rows,cursor:{bottom:"more"}},
  "HFI_Research","2026-10-23T03:30:00Z",now);
 assert.equal(page([recent,old,swapped]).reachedWindowStart,true);
 assert.equal(page([recent,old,fakePinned]).reachedWindowStart,false);
 assert.equal(page([recent,old,swapped]).posts.length,1);
});
test("spoofed, pinned and reposted old items never prove lookback coverage",()=>{
 const younger=sample({id:"2113177723749420002"});
 const older=sample({id:"2113177723749420003",created_at:"2026-10-23T03:20:00Z"});
 const sorted=[younger,older];
 for(const rows of [
  [older,younger],
  [younger,{...older,author:{screen_name:"spoof"}}],
  [younger,{...older,reposted_by:{screen_name:"HFI_Research"}}],
  [younger,{...older,id:"not-a-post"}],
  [younger,{...older,text:""}],
 ]) {
  const page=parseFxTimeline({code:200,results:rows,cursor:{bottom:"more"}},
   "HFI_Research","2026-10-23T03:30:00Z",now);
  assert.equal(page.reachedWindowStart,false);
 }
 assert.equal(sorted.length,2);
});


test("high-volume accounts have deeper paging under a per-source runtime ceiling",()=>{
 const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(source,/const PAGE_LIMIT = 6/);
 assert.match(source,/const MAX_SCAN_MS = 18_000/);
 assert.match(source,/if\(page>0 && Date\.now\(\)-startedAt>=MAX_SCAN_MS\)break/);
 assert.match(source,/page_cursor:cursor,window_start_at:window\.startAt/);
});

test("persisted green source cannot stay healthy when its checkpoint is stale",()=>{
 const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(source,/HEALTH_COMPLETION_MAX_AGE_HOURS = 15/);
 assert.match(source,/const stale=found\.health==="healthy"/);
 assert.match(source,/found\.uncovered_before\|\|stale\?"partial"/);
});

test("ambiguous FxEmbed continuation 404 resets the poisoned cursor but retains a coverage gap",()=>{
 const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(source,/response\.status===404 && cursor/);
 assert.match(source,/uncovered_before:missingBefore\|\|window\.startAt/);
 assert.match(source,/health:"partial"/);
 assert.match(source,/page_cursor:null,window_start_at:null,next_attempt_at:plus\(now,5\)/);
 assert.match(source,/const complete=parsed\.reachedWindowStart \|\|/);
 assert.match(source,/const completeGapMarker = \{uncovered_before:unresolvedGap\}/);
 assert.doesNotMatch(source,/response\.status===404 && cursor[\s\S]{0,700}health:"healthy"/);
});



test("unfiltered head preserves boundary observations and 404 retries stay on the same host",()=>{
 const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.doesNotMatch(source,/searchParams\.set\("since"/);
 assert.match(source,/if\(response\.status===404 && Date\.now\(\)-startedAt<MAX_SCAN_MS-1500\)/);
 assert.match(source,/parseFxTimeline\(JSON\.parse\(body\),handle,window\.startAt,now\)/);
 assert.match(source,/const recentlyActive404=message==="HTTP 404"/);
});
test("repeating a provider cursor cannot permanently trap an account",()=>{
 const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(source,/const invalidCursor=message==="Repeated pagination cursor"/);
 assert.match(source,/invalidCursor\?\{uncovered_before:missingBefore\|\|window\.startAt\}/);
 assert.match(source,/page_cursor:invalidCursor\?null/);
});
test("later-page provider failure preserves partial X data and continuation cursor",()=>{
 const code=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(code,/const hadPartialData=fetched>0/);
 assert.match(code,/health:invalidCursor\|\|hadPartialData\?"partial"/);
 assert.match(code,/page_cursor:invalidCursor\?null:hadPartialData\?cursor:window\.cursor/);
 assert.doesNotMatch(code,/page_cursor:invalidCursor\?null:hadPartialData\?cursor:claim\.resume_cursor/);
 assert.match(code,/window_start_at:invalidCursor\?null:hadPartialData\?window\.startAt:/);
 assert.match(code,/next_attempt_at:plus\(now,invalidCursor\|\|hadPartialData\|\|recentlyActive404\?5:30\)/);
});


test("transient continuation 404 receives one same-cursor budgeted retry before gap handling",()=>{
 const code=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(code,/if\(response\.status===404 && Date\.now\(\)-startedAt<MAX_SCAN_MS-1500\)/);
 assert.match(code,/signal:AbortSignal\.timeout\(Math\.min\(5000,remaining\)\)/);
 assert.match(code,/response=await fetchImpl\(url\.toString\(\),\{/);
 const sameCursorRetry=code.indexOf("An attributed timeline can intermittently return 404");
 const partial404=code.indexOf("if(response.status===404 && cursor) {");
 assert.ok(sameCursorRetry>0 && partial404>sameCursorRetry);
 // A repeated 404 still falls through to the retained historical gap path.
 assert.match(code,/uncovered_before:missingBefore\|\|window\.startAt/);
 assert.match(code,/health:"partial",last_error:"HTTP 404 on continuation/);
});

test("retry selection separates fresh successful checks from unresolved historical-only gaps",()=>{
 const clock=new Date(now);
 const row={health:"healthy",last_completed_at:now,last_error:null,page_cursor:null};
 assert.equal(xWireFreshCheckComplete(row,clock),true);
 const historic={...row,health:"partial",last_error:X_WIRE_HISTORICAL_GAP_ERROR};
 assert.equal(xWireFreshCheckComplete(historic,clock),true);
 assert.equal(xWireNeedsRetry(historic,clock),false);
 for(const bad of [
   {...historic,last_error:"HTTP 404 on continuation"},
   {...row,health:"unavailable",last_error:"HTTP 404"},
   {...row,page_cursor:"pending"},
   {...row,last_completed_at:"2026-10-22T06:00:00Z"},
   {...row,last_completed_at:"2026-10-24T06:00:00Z"},
 ])assert.equal(xWireNeedsRetry(bad,clock),true);
 assert.equal(xWireNeedsRetry(undefined,clock),true);
});

test("existing authorised source-only continuation slots retry only due incomplete sources",()=>{
 const handler=readFileSync(new URL("../lib/cron-research-intelligence-handler.ts",import.meta.url),"utf8");
 const retry=handler.indexOf("getXWireDurable({retryOnly:true})");
 assert.ok(retry>handler.indexOf("if (!authorised(request))"));
 assert.ok(retry>handler.indexOf("if (scheduledSourceOnlyEnabled(process.env))"));
 assert.ok(retry<handler.indexOf('status: "not_required"',retry));
 assert.ok(handler.indexOf("if (options.sourceOnlyRetry")<retry);
 assert.match(handler,/if \(options\.sourceOnlyRetry && !scheduledSourceOnlyEnabled\(process\.env\)\)/);
 const wire=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(wire,/opts\.retryOnly\?X_CORE_ROSTER\.filter/);
 assert.match(wire,/claim_x_wire_account/);
 assert.match(wire,/ignoreDuplicates:true/);
});

test("failure-only search fallback is restricted to attributed discovery, not coverage proof",()=>{
 const url=new URL(xWireSearchFallbackUrl("HormuzReport","2026-10-23T03:30:00Z"));
 assert.equal(url.origin,"https://api.fxtwitter.com");
 assert.equal(url.pathname,"/2/search");
 assert.equal(url.searchParams.get("q"),"from:HormuzReport since:2026-10-23");
 assert.equal(url.searchParams.get("feed"),"latest");
 assert.equal(url.searchParams.get("count"),"20");
 assert.throws(()=>xWireSearchFallbackUrl("GordianKnotDev",now));
 assert.throws(()=>xWireSearchFallbackUrl("evil OR from:other",now));
 const wire=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 const fallback=wire.slice(wire.indexOf("async function recoverSearchLeads"),wire.indexOf("for(let page=0;"));
 assert.match(fallback,/parseFxTimeline/);
 assert.match(fallback,/persistPage\(parsed\)/);
 assert.doesNotMatch(fallback,/last_completed_at:|uncovered_before:|original_verified:true/);
 assert.match(wire,/const rescued=message==="HTTP 404"\?await recoverSearchLeads\(\):0/);
 assert.match(wire,/const rescued=await recoverSearchLeads\(\)/);
});

test("documented 100-status FxEmbed page is accepted, oversized 101-status page is rejected",()=>{
 const results=Array.from({length:X_WIRE_PROVIDER_PAGE_SIZE},(_,i)=>
  sample({id:"211317772374942"+String(1000+i)}));
 const page=parseFxTimeline({code:200,results,cursor:{bottom:"provider-next"}},
  "HFI_Research","2026-10-23T03:30:00Z",now);
 assert.equal(page.total,100);
 assert.equal(page.posts.length,100);
 assert.equal(page.reachedWindowStart,false);
 assert.throws(()=>parseFxTimeline({code:200,results:[...results,results[0]]},
  "HFI_Research","2026-10-23T03:30:00Z",now),/Unexpected X provider page/);
 const durable=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(durable,/const PAGE_SIZE = X_WIRE_PROVIDER_PAGE_SIZE/);
});

test("an expired saved continuation cannot be reinstated after first-page provider failure",()=>{
 const expired=xWireRequestWindow(now,"2026-10-18T06:00:00Z",
  "stale-provider-token","2026-10-19T00:00:00Z");
 assert.equal(expired.resumed,false);
 assert.equal(expired.cursor,null);
 assert.equal(expired.gap,true);
 const durable=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(durable,/page_cursor:invalidCursor\?null:hadPartialData\?cursor:window\.cursor/);
 assert.match(durable,/window\.cursor\?window\.startAt:null/);
 assert.doesNotMatch(durable,/hadPartialData\?cursor:claim\.resume_cursor/);
});

test("expired historical X gaps use a validated recent head without claiming history was recovered",()=>{
 const auditNow="2026-11-10T07:30:00.000Z";
 const completed="2026-10-27T22:49:14.003Z";
 const historicalGap="2026-10-27T22:19:14.003Z";
 const lastValidatedPost="2026-11-09T13:27:38.000Z";
 const anchor=xWireRecoveryAnchor(auditNow,completed,historicalGap,72,lastValidatedPost);
 assert.equal(anchor,lastValidatedPost);
 const restarted=xWireRequestWindow(auditNow,anchor,
  "expired-opaque-token","2026-11-06T13:33:31.918Z");
 assert.equal(restarted.resumed,false);
 assert.equal(restarted.cursor,null);
 assert.equal(restarted.gap,true);
 assert.equal(restarted.startAt,"2026-11-09T12:57:38.000Z");
 // Existing record of missing older coverage must survive even when a
 // fresh page crosses its newer window boundary.
 const durable=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(durable,/existing\?\.last_observed_post_at \?\? null/);
 assert.match(durable,/const completeGapMarker = \{uncovered_before:unresolvedGap\}/);
 assert.match(durable,/ms\(window\.startAt\)>ms\(missingBefore\)/);
});

test("recent completed checkpoints remain the preferred anchor over partial newer observations",()=>{
 const nowIso="2026-11-10T07:30:00.000Z";
 const oldGap="2026-10-27T22:19:14.003Z";
 const checkpoint="2026-11-10T01:44:40.326Z";
 assert.equal(xWireRecoveryAnchor(nowIso,checkpoint,oldGap,72,
  "2026-11-10T07:00:00.000Z"),checkpoint);
 // No validated observation in range means we do not invent a new anchor.
 assert.equal(xWireRecoveryAnchor(nowIso,"2026-10-27T22:49:14.003Z",oldGap,72,
  "2026-11-05T01:00:00.000Z"),"2026-10-27T22:49:14.003Z");
});


test("head 404 alternate page-size probe is bounded and never weakens coverage proof",()=>{
 const source=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 const alternate=source.indexOf('url.searchParams.set("count","20")');
 const originalRetry=source.indexOf("An attributed timeline can intermittently return 404");
 const continuation=source.indexOf("if(response.status===404 && cursor) {");
 assert.ok(originalRetry>0 && alternate>originalRetry && continuation>alternate);
 assert.match(source,/response.status===404 && !cursor && Date.now\(\)-startedAt<MAX_SCAN_MS-2500/);
 assert.match(source,/if\(smaller.status===200\)\{response=smaller;requestedPageSize=20;\}/);
 assert.match(source,/parsed.total<requestedPageSize/);
 assert.match(source,/parsed.total>=requestedPageSize/);
 assert.doesNotMatch(source,/if\(smaller.status===200\)[^\n]+last_completed_at/);
});

test("existing authorised Research Gap handoff slots also perform due-only X retries in source-only mode",()=>{
 const source=readFileSync(new URL("../app/api/cron/research-gap/handoff/route.ts",import.meta.url),"utf8");
 const handoff=source.indexOf("const result=await handleScheduledResearchGapHandoff(request)");
 const retry=source.indexOf("await getXWireDurable({retryOnly:true})");
 assert.ok(handoff>0 && retry>handoff);
 assert.match(source,/scheduledSourceOnlyEnabled\(process.env\)/);
 assert.match(source,/body.status==="completed"/);
 assert.match(source,/x_wire_extra_due_retry/);
 assert.doesNotMatch(source,/runXWireDurable\(/);
});

test("resumed cursor completion cannot claim the retry time as fresh head coverage",()=>{
 const retry="2026-11-29T14:08:18.780Z";
 const previous="2026-11-28T04:03:07.985Z";
 const window=xWireRequestWindow(retry,previous,"saved-cursor","2026-11-28T03:33:07.985Z");
 assert.equal(window.resumed,true);
 assert.equal(xWireCompletionCheckpoint(retry,window,previous),"2026-11-28T06:03:07.985Z");
 assert.equal(xWireCompletionCheckpoint(retry,window,"2026-11-28T09:00:00Z"),"2026-11-28T09:00:00.000Z");
 const fresh=xWireRequestWindow(retry,previous,null,null);
 assert.equal(xWireCompletionCheckpoint(retry,fresh,previous),retry);
 assert.equal(xWireNeedsRetry({health:"partial",last_completed_at:retry,last_error:"Continuation completed; fresh head pending",page_cursor:null},new Date(retry),2.5),true);
 const wire=readFileSync(new URL("../lib/x-wire-durable.ts",import.meta.url),"utf8");
 assert.match(wire,/last_completed_at:completedAt/);
 assert.match(wire,/next_attempt_at:plus\(now,window\.resumed\?5:30\)/);
 assert.match(wire,/health:window\.resumed\|\|parsed\.malformed\|\|unresolvedGap\?"partial":"healthy"/);
});
