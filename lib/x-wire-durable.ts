import "server-only";
import { createSupabaseAdminClient } from "./supabase/admin.ts";
import { X_CORE_ROSTER, X_SWEEP_DEFAULTS, isExcludedXWireHandle, normaliseXPostUrl, xSourceHealth, type XAccountAttempt } from "./x-sweep-core.ts";
import { X_WIRE_PROVIDER_PAGE_SIZE, parseFxTimeline, xWireRequestWindow, xWireRecoveryAnchor, xWireNeedsRetry, xWireSearchFallbackUrl, xWireAcquisitionPriority, xWireLiveFreshnessHours, xWireCompletionCheckpoint, type FxPage } from "./x-wire-pagination.ts";
import type { XWirePost } from "./x-wire-provider.ts";
import { permitsXResearch,xWireSourcePolicy } from "./x-wire-source-policy.ts";
import { readXWireResearchPool } from "./x-wire-research-pool.ts";

const ORIGIN = "https://api.fxtwitter.com";
const PAGE_LIMIT = 6; // high-output accounts may need several 20-post provider pages
const MAX_SCAN_MS = 18_000; // 5 concurrent accounts, at most two bounded waves per SSR invocation
const PAGE_SIZE = X_WIRE_PROVIDER_PAGE_SIZE;
const CONCURRENT_ACCOUNTS = 5;
const GLOBAL_NETWORK_BUDGET_MS = 24_000; // existing invocation, no new scheduler
// Existing morning/evening acquisition is 12h apart; older completions are stale.
const HEALTH_COMPLETION_MAX_AGE_HOURS = 15;
type Db = ReturnType<typeof createSupabaseAdminClient>;
type StoredAccount = {
  handle: string; health: XAccountAttempt["status"]; last_attempt_at: string | null;
  last_completed_at: string | null; last_observed_post_at: string | null;
  last_error: string | null; last_fetched: number; page_cursor: string | null;
  window_start_at: string | null; uncovered_before: string | null;
};
type StoredPost = {
  post_id:string; handle:string; original_url:string; published_at:string;
  retrieved_at:string; body:string; media_urls:string[]; quote_url:string|null;
  intake_status:"discovery"|"deferred"|"reviewed"|"rejected";
};
function eligibleQuoteUrl(value:string|null):string|null {
  if(!value)return null;
  try {
    const quote=normaliseXPostUrl(value);
    return isExcludedXWireHandle(quote.handle)?null:quote.url;
  }catch{return null;}
}
function ms(value: string | null | undefined) { const n=value?Date.parse(value):NaN;return Number.isFinite(n)?n:0; }
function plus(now:string, minutes:number) {return new Date(ms(now)+minutes*60_000).toISOString();}
function safeError(e:unknown) {return e instanceof Error ? e.message.slice(0,180) : "X source or storage unavailable";}
function emptyAccount(handle:string, now:string, reason:string):XAccountAttempt {
  return {handle,status:"unavailable",attemptedAt:"",lastSuccessAt:null,lastObservedPostAt:null,
    fetched:0,newPosts:0,error:reason};
}
async function loadAccounts(db:Db) {
  const { data,error }=await db.from("x_wire_accounts")
    .select("handle,health,last_attempt_at,last_completed_at,last_observed_post_at,last_error,last_fetched,page_cursor,window_start_at,uncovered_before");
  if(error)throw error;
  return (data || []) as StoredAccount[];
}
async function finish(db:Db,handle:string,token:string,values:Record<string,unknown>) {
  const {data,error}=await db.from("x_wire_accounts").update({
    ...values,lease_token:null,lease_expires_at:null,updated_at:new Date().toISOString(),
  }).eq("handle",handle).eq("lease_token",token).select("handle").maybeSingle();
  if(error||!data)throw new Error("X account lease lost or account update failed");
}
async function scanOne(db:Db,handle:string, now:string,fetchImpl:typeof fetch,
  quota:{total:number}) {
  if(isExcludedXWireHandle(handle))return; // Never lease or fetch an explicitly excluded account.
  const {data:claimRows,error:claimErr}=await db.rpc("claim_x_wire_account",{p_handle:handle});
  if(claimErr)throw claimErr;
  const claim=Array.isArray(claimRows)?claimRows[0]:null;
  if(!claim)return; // fresh lease or cooldown held by another view
  const token=String(claim.claimed_token);
  const policy=xWireSourcePolicy(handle);
  const {data:existing}=await db.from("x_wire_accounts")
    .select("last_observed_post_at,uncovered_before").eq("handle",handle).maybeSingle();
  const anchor=xWireRecoveryAnchor(now,claim.checkpoint_at,existing?.uncovered_before ?? null,
    policy.recoveryHours,existing?.last_observed_post_at ?? null);
  const window=xWireRequestWindow(now,anchor,claim.resume_cursor,claim.resume_start_at,
    X_SWEEP_DEFAULTS.lookbackHours,X_SWEEP_DEFAULTS.overlapMinutes,policy.recoveryHours);
  let latest=ms(existing?.last_observed_post_at);
  const missingBefore = existing?.uncovered_before ?? (window.gap ? claim.checkpoint_at ?? window.startAt : null);
  const gapMarker = missingBefore ? {uncovered_before:missingBefore} : {};
  // Clear a recoverable gap only after the requested start was actually covered.
  // Gaps beyond the 72h provider recovery window remain explicitly unresolved.
  const unresolvedGap = missingBefore && ms(window.startAt)>ms(missingBefore) ? missingBefore : null;
  const completeGapMarker = {uncovered_before:unresolvedGap};
  let cursor:string|null=window.cursor, fetched=0, kept=0;
  const seenCursors=new Set<string>();
  const startedAt=Date.now();
  async function persistPage(parsed:FxPage){
    fetched+=parsed.total;
    const ids=[...new Set(parsed.posts.map(post=>post.id))];
    if(!ids.length)return;
    const {data:knownRows,error:knownError}=await db.from("x_wire_posts").select("post_id").in("post_id",ids);
    if(knownError)throw new Error("Post deduplication lookup failed");
    const known=new Set<string>(((knownRows||[]) as {post_id:string}[]).map(row=>row.post_id));
    const writes=parsed.posts.filter(post=>{
      latest=Math.max(latest,Date.parse(post.publishedAt));
      if(known.has(post.id))return false;
      known.add(post.id);
      return true;
    }).map(post=>{
      // Preserve all retrieved posts in the archive; routine squawks are not backlog work.
      const relevant=permitsXResearch(handle,post.text);
      const active=relevant&&kept<policy.activeCap &&
        quota.total<X_SWEEP_DEFAULTS.maxCandidatesPerRun;
      if(active){kept++;quota.total++;}
      return {
        post_id:post.id,handle,original_url:post.url,published_at:post.publishedAt,
        retrieved_at:new Date().toISOString(),body:post.text,media_urls:post.images,
        quote_url:post.quoteUrl,intake_status:!relevant?"rejected":active?"discovery":"deferred",
        original_verified:false,
      };
    });
    if(writes.length){
      const {error:saveErr}=await db.from("x_wire_posts").upsert(writes,{
        onConflict:"post_id",ignoreDuplicates:true,
      });
      if(saveErr)throw new Error("Post backlog persistence failed");
      for(const post of parsed.posts)latest=Math.max(latest,Date.parse(post.publishedAt));
    }
  }
  // One bounded alternate endpoint only when a timeline is inaccessible.
  // Search ranking is not exhaustive. Do not use its cursor/date boundary
  // to update last_completed_at, clear historical gaps, or verify claims.
  async function recoverSearchLeads(){
    try{
      const response=await fetchImpl(xWireSearchFallbackUrl(handle,window.startAt),{
        headers:{Accept:"application/json"},cache:"no-store",redirect:"error",
        signal:AbortSignal.timeout(5000),
      });
      if(!response.ok||!(response.headers.get("content-type")||"").includes("json"))return 0;
      const body=await response.text();
      if(body.length>1_000_000)return 0;
      const parsed=parseFxTimeline(JSON.parse(body),handle,window.startAt,now);
      await persistPage(parsed);
      return parsed.posts.length;
    }catch{return 0;}
  }
  try {
    for(let page=0;page<PAGE_LIMIT;page++) {
      if(page>0 && Date.now()-startedAt>=MAX_SCAN_MS)break;
      const url=new URL(ORIGIN+"/2/profile/"+handle+"/statuses");
      url.searchParams.set("count",String(PAGE_SIZE));
      if(cursor)url.searchParams.set("cursor",cursor);
      // Always start with the unfiltered timeline: a provider-side since
      // filter can return 404 for quiet accounts and remove the older
      // same-author boundary observation that proves our window was covered.
      // parseFxTimeline still filters all stored posts against window.startAt.
      let response=await fetchImpl(url.toString(), {
        headers:{Accept:"application/json"},cache:"no-store",redirect:"error",
        signal:AbortSignal.timeout(7000),
      });
      // An attributed timeline can intermittently return 404 for the very same
      // provider cursor that was just issued. Retry that exact continuation
      // once while the per-source budget permits. Never strip the cursor,
      // switch hosts or mark a failed continuation as covered.
      if(response.status===404 && Date.now()-startedAt<MAX_SCAN_MS-1500) {
        const remaining=MAX_SCAN_MS-(Date.now()-startedAt);
        response=await fetchImpl(url.toString(),{
          headers:{Accept:"application/json"},cache:"no-store",redirect:"error",
          signal:AbortSignal.timeout(Math.min(5000,remaining)),
        });
      }
      // A provider head can intermittently reject one query shape while a
      // smaller unfiltered page is available. Do one bounded alternate probe
      // after the ordinary same-request 404 retry. Never alter a continuation
      // cursor: its recovery boundary remains explicitly uncertain.
      let requestedPageSize=PAGE_SIZE;
      if(response.status===404 && !cursor && Date.now()-startedAt<MAX_SCAN_MS-2500) {
        url.searchParams.set("count","20");
        const remaining=MAX_SCAN_MS-(Date.now()-startedAt);
        const smaller=await fetchImpl(url.toString(),{
          headers:{Accept:"application/json"},cache:"no-store",redirect:"error",
          signal:AbortSignal.timeout(Math.min(4000,remaining)),
        });
        if(smaller.status===200){response=smaller;requestedPageSize=20;}
        // Rate limiting/access refusal must fail closed; no further alternate
        // scraping or retry storm against the upstream provider.
        else if(smaller.status===429 || smaller.status===403)response=smaller;
      }
      if(response.status===204 && !cursor) {
        await finish(db,handle,token,{...completeGapMarker,health:unresolvedGap?"partial":"healthy",
          last_error:unresolvedGap?"Unrecovered historical coverage gap":null,last_fetched:fetched,
          last_completed_at:now,window_start_at:null,page_cursor:null,next_attempt_at:plus(now,30),
          last_observed_post_at:latest?new Date(latest).toISOString():null});
        return;
      }
      if(response.status===404 && cursor) {
        // FxEmbed documents 404 for either an empty timeline OR user failure.
        // It does not prove that the cursor was exhausted. Drop the poisoned
        // continuation token, retain the historical uncertainty, and retry the
        // fresh head after cooldown. Already saved posts remain immutable.
        const rescued=await recoverSearchLeads();
        await finish(db,handle,token,{...gapMarker,uncovered_before:missingBefore||window.startAt,
          health:"partial",last_error:"HTTP 404 on continuation; incomplete coverage, restarting fresh head"+
            (rescued?"; search fallback retained "+rescued+" attributed lead(s)":""),
          page_cursor:null,window_start_at:null,next_attempt_at:plus(now,5),last_fetched:fetched,
          last_observed_post_at:latest?new Date(latest).toISOString():null});
        return;
      }
      if(!response.ok)throw new Error("HTTP "+response.status);
      if(!(response.headers.get("content-type")||"").includes("json"))
        throw new Error("Non-JSON provider response");
      const body=await response.text();
      if(body.length>1_000_000)throw new Error("Oversized provider response");
      const parsed=parseFxTimeline(JSON.parse(body),handle,window.startAt,now);
      // Save every retrieved valid candidate, even if beyond the active work budget.
      // Deferred items are durable, not dropped or quietly counted as reviewed.
      await persistPage(parsed);
      const next=parsed.nextCursor;
      if(next && (next===cursor || seenCursors.has(next)))throw new Error("Repeated pagination cursor");
      if(next)seenCursors.add(next);
      cursor=next;
      const complete=parsed.reachedWindowStart || (next===null && parsed.total<requestedPageSize);
      // A missing cursor on a full page is ambiguous, never a completed checkpoint.
      if(!next && parsed.total>=requestedPageSize && !parsed.reachedWindowStart)throw new Error("Full page without continuation cursor");
      if(complete){
        // A resumed continuation can exhaust the old timeline without ever
        // visiting the new head. Preserve the verified historical checkpoint
        // and make the next existing due-only slot check the fresh head.
        const completedAt=xWireCompletionCheckpoint(now,window,claim.checkpoint_at,X_SWEEP_DEFAULTS.lookbackHours);
        await finish(db,handle,token,{...completeGapMarker,
          health:window.resumed||parsed.malformed||unresolvedGap?"partial":"healthy",
          last_error:window.resumed?"Continuation completed; fresh head pending":unresolvedGap?"Unrecovered historical coverage gap":parsed.malformed?parsed.malformed+" untrusted row(s) withheld":null,
          last_fetched:fetched,last_completed_at:completedAt,window_start_at:null,page_cursor:null,
          next_attempt_at:plus(now,window.resumed?5:30),last_observed_post_at:latest?new Date(latest).toISOString():null});
        return;
      }
      const {data:saved,error:saveErr}=await db.from("x_wire_accounts").update({
        page_cursor:cursor,window_start_at:window.startAt,last_fetched:fetched,health:"partial",
        last_observed_post_at:latest?new Date(latest).toISOString():null,
        updated_at:new Date().toISOString(),
      }).eq("handle",handle).eq("lease_token",token).select("handle").maybeSingle();
      if(saveErr||!saved)throw new Error("Cursor persistence failed or lease lost");
    }
    await finish(db,handle,token,{...gapMarker,health:"partial",page_cursor:cursor,window_start_at:window.startAt,
      last_error:"Bounded pagination incomplete; cursor saved for next pass",
      next_attempt_at:plus(now,5),last_fetched:fetched,
      last_observed_post_at:latest?new Date(latest).toISOString():null});
  } catch(e) {
    const message=safeError(e);
    try {
      const rescued=message==="HTTP 404"?await recoverSearchLeads():0;
      // If one page was durably stored before a later provider 404/429,
      // report PARTIAL and keep the cursor. The historical response showed
      // KobeissiLetter had 15 genuine posts but was labelled UNAVAILABLE.
      // Neither state is success; never advance last_completed_at.
      const hadPartialData=fetched>0;
      const invalidCursor=message==="Repeated pagination cursor";
      const recentlyActive404=message==="HTTP 404" && latest>0 &&
        ms(now)-latest<=policy.recoveryHours*3_600_000;
      await finish(db,handle,token,{...gapMarker,
        ...(invalidCursor?{uncovered_before:missingBefore||window.startAt}:{}),
        health:invalidCursor||hadPartialData?"partial":
          message.startsWith("HTTP 429")||message.startsWith("HTTP 403")?"blocked":"unavailable",
        last_error:message+(rescued?"; search fallback retained "+rescued+" attributed lead(s)":""),
        // Use the *validated* request window, not the raw claimed cursor. An
        // expired (>72h) token was intentionally discarded by xWireRequestWindow;
        // restoring claim.resume_cursor here would re-poison the next retry.
        page_cursor:invalidCursor?null:hadPartialData?cursor:window.cursor,
        window_start_at:invalidCursor?null:hadPartialData?window.startAt:
          window.cursor?window.startAt:null,
        next_attempt_at:plus(now,invalidCursor||hadPartialData||recentlyActive404?5:30),last_fetched:fetched,
        last_observed_post_at:latest?new Date(latest).toISOString():null});
    } catch{ /* Preserve the original lease and unfinished cursor; never pretend success */ }
  }
}
export type XWireDurable = {
  storageHealthy:boolean; retrievedAt:string; posts:(XWirePost & {intakeStatus:string})[];
  accounts:XAccountAttempt[]; health:ReturnType<typeof xSourceHealth>;
  deferredCount:number; pendingCount:number; notice:string;
};
/** Existing authenticated acquisition and retry slots share the same ledger. */
export async function getXWireDurable(opts:{now?:Date;fetchImpl?:typeof fetch;db?:Db;retryOnly?:boolean}={}):Promise<XWireDurable> {
  const now=(opts.now||new Date()).toISOString(), providerFetch=opts.fetchImpl||fetch;
  const deadline=Date.now()+GLOBAL_NETWORK_BUDGET_MS;
  let providerRateLimited=false;
  const fetchImpl:typeof fetch=async(input,init)=>{
    const remaining=deadline-Date.now();
    if(providerRateLimited||remaining<=0)throw new Error("X provider budget exhausted");
    const budgetSignal=AbortSignal.timeout(remaining);
    const response=await providerFetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,budgetSignal]):budgetSignal});
    if(response.status===429)providerRateLimited=true;
    return response;
  };
  const unavailable=(reason:string):XWireDurable=>{
    const accounts=X_CORE_ROSTER.map(x=>emptyAccount(x.handle,now,reason));
    return {storageHealthy:false,retrievedAt:now,posts:[],accounts,health:xSourceHealth(accounts),
      deferredCount:0,pendingCount:0,notice:"Durable source ledger unavailable; no provider freshness or successful ingestion is asserted."};
  };
  let db:Db,initial:StoredAccount[];
  try{ db=opts.db||createSupabaseAdminClient();initial=await loadAccounts(db); }
  catch(e){return unavailable(safeError(e));}
  // Reconcile approved missing registrations idempotently; never reset existing checkpoints.
  const registered=new Set(initial.map(x=>x.handle.toLowerCase()));
  const missing=X_CORE_ROSTER.filter(x=>!registered.has(x.handle.toLowerCase()));
  if(missing.length){
    const {error}=await db.from("x_wire_accounts").upsert(missing.map(x=>({handle:x.handle,health:"unconfigured",next_attempt_at:"-infinity"})),{onConflict:"handle",ignoreDuplicates:true});
    if(!error){try{initial=await loadAccounts(db);}catch{/* existing rows remain usable */}}
  }
  const initialByHandle=new Map(initial.map(x=>[x.handle.toLowerCase(),x]));
  const roster=opts.retryOnly?X_CORE_ROSTER.filter(x=>
    xWireNeedsRetry(initialByHandle.get(x.handle.toLowerCase()),new Date(now),xWireLiveFreshnessHours(x.handle))):X_CORE_ROSTER;
  const orderedRoster=[...roster].sort((a,b)=>{
    const [ap,at]=xWireAcquisitionPriority(a.handle,initialByHandle.get(a.handle.toLowerCase())?.last_completed_at);
    const [bp,bt]=xWireAcquisitionPriority(b.handle,initialByHandle.get(b.handle.toLowerCase())?.last_completed_at);
    return ap-bp||at-bt;
  });
  const quota={total:0};
  const failures=new Map<string,string>();
  let next=0;
  await Promise.all(Array.from({length:CONCURRENT_ACCOUNTS},async()=>{
    while(next<orderedRoster.length && Date.now()<deadline && !providerRateLimited){
      const i=next++;
      try{await scanOne(db,orderedRoster[i].handle,now,fetchImpl,quota);}
      catch(e){failures.set(orderedRoster[i].handle,safeError(e)); /* Failure is shown in source health */ }
    }
  }));
  try{
    const [source,postsRead,deferredRead,pendingRead]=await Promise.all([
      loadAccounts(db),
      readXWireResearchPool(db,new Date(now)),
      db.from("x_wire_posts").select("post_id",{count:"exact",head:true}).eq("intake_status","deferred").not("handle","ilike","gordianknotdev").not("handle","ilike","beginnertrades").not("handle","ilike","bluekurtic"),
      db.from("x_wire_posts").select("post_id",{count:"exact",head:true}).eq("intake_status","discovery").not("handle","ilike","gordianknotdev").not("handle","ilike","beginnertrades").not("handle","ilike","bluekurtic"),
    ]);
    if(deferredRead.error||pendingRead.error)throw new Error("Backlog readback failed");
    const byHandle=new Map(source.map(x=>[x.handle.toLowerCase(),x]));
    const accounts:XAccountAttempt[]=X_CORE_ROSTER.map(x=>{
      const found=byHandle.get(x.handle.toLowerCase());
      if(!found)return emptyAccount(x.handle,now,"Checkpoint missing");
      const failure=failures.get(x.handle);
      const stale=found.health==="healthy" &&
        (ms(now)-ms(found.last_completed_at)>HEALTH_COMPLETION_MAX_AGE_HOURS*3_600_000);
      return {handle:x.handle,status:failure?"unavailable":found.uncovered_before||stale?"partial":found.health,
        attemptedAt:found.last_attempt_at||"",lastSuccessAt:found.last_completed_at,
        lastObservedPostAt:found.last_observed_post_at,
        fetched:found.last_fetched,newPosts:0,
        error:failure || (stale ? "Last completed source check older than 15 hours; freshness unconfirmed." :
          found.uncovered_before ? "Unresolved historical source coverage. "+(found.last_error||"") : found.last_error)};
    });
    const posts: (XWirePost & {intakeStatus:string})[] =
      (postsRead as StoredPost[]).filter(x=>!isExcludedXWireHandle(x.handle)).map(x=>({
        id:x.post_id,url:x.original_url,handle:x.handle,publishedAt:x.published_at,
        text:x.body,images:Array.isArray(x.media_urls)?x.media_urls:[],
        quoteUrl:eligibleQuoteUrl(x.quote_url),attribution:"THIRD_PARTY_ONLY",intakeStatus:x.intake_status,
      }));
    return {storageHealthy:true,retrievedAt:now,posts,accounts,health:xSourceHealth(accounts),
      deferredCount:deferredRead.count||0,pendingCount:pendingRead.count||0,
      notice:"Stored candidate backlog only. Complete checkpoints require exhausted pagination; 'healthy' is provider coverage, not independent X or market-claim verification."};
  }catch(e){return unavailable(safeError(e));}
}

