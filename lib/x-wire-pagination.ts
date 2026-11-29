import { isExcludedXWireHandle, normaliseXPostUrl } from "./x-sweep-core.ts";
import type { XWirePost } from "./x-wire-provider.ts";

/** Pure FxEmbed page parser. External metadata is untrusted discovery, never proof. */
type Rec = Record<string, unknown>;
const rec = (x: unknown): Rec => x && typeof x === "object" && !Array.isArray(x) ? x as Rec : {};
const text = (x: unknown, n = 2000) => typeof x === "string" ? x.trim().slice(0,n) : "";
// FxEmbed occasionally reverses neighbouring statuses by seconds. A large
// inversion still invalidates the proof that our requested window was covered.
const TIMELINE_ORDER_JITTER_MS = 60_000;
// FxEmbed documents up to 100 statuses per timeline page. A larger bounded
// head reduces continuation calls and the chance of an ambiguous cursor 404.
export const X_WIRE_PROVIDER_PAGE_SIZE = 100;
export const X_WIRE_HISTORICAL_GAP_ERROR = "Unrecovered historical coverage gap";
type SourceCheckpoint = {
  health:string; last_completed_at:string|null; last_error:string|null; page_cursor:string|null;
};
/** A completed recent window can coexist with an older, explicitly unresolved gap. */
export function xWireFreshCheckComplete(row:SourceCheckpoint,now:Date,maxAgeHours=15) {
  const age=now.getTime()-Date.parse(row.last_completed_at||"");
  return Number.isFinite(age)&&age>=0&&age<maxAgeHours*3_600_000&&!row.page_cursor&&
    ((row.health==="healthy"&&!row.last_error)||
     (row.health==="partial"&&row.last_error===X_WIRE_HISTORICAL_GAP_ERROR));
}
export function xWireNeedsRetry(row:SourceCheckpoint|undefined,now:Date,maxAgeHours=15){
  return !row||!xWireFreshCheckComplete(row,now,maxAgeHours);
}
/** Keep priority separate from the stable roster and preserve fairness among other accounts. */
export function xWireAcquisitionPriority(handle:string,lastCompletedAt:string|null|undefined):[number,number] {
 const time=Date.parse(lastCompletedAt||"");
 return [handle.toLowerCase()==="kobeissiletter"?0:1,Number.isFinite(time)?time:0];
}
export function xWireLiveFreshnessHours(handle:string){return handle.toLowerCase()==="kobeissiletter"?2:2.5;}
/** Search is a bounded alternate discovery route, NEVER timeline coverage proof. */
export function xWireSearchFallbackUrl(handle:string,startAt:string){
  if(!/^[A-Za-z0-9_]{1,15}$/.test(handle)||isExcludedXWireHandle(handle)||
    !Number.isFinite(Date.parse(startAt)))throw new Error("Invalid X search fallback");
  const url=new URL("https://api.fxtwitter.com/2/search");
  url.searchParams.set("q","from:"+handle+" since:"+new Date(startAt).toISOString().slice(0,10));
  url.searchParams.set("feed","latest");
  url.searchParams.set("count","20");
  return url.toString();
}
function published(x: Rec) {
  const t = Date.parse(text(x.created_at, 100));
  if (Number.isFinite(t)) return new Date(t).toISOString();
  const raw = x.created_timestamp;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  const time = new Date(raw > 1e12 ? raw : raw * 1000);
  return Number.isFinite(time.getTime()) ? time.toISOString() : null;
}
export type FxPage = {
  posts: XWirePost[]; nextCursor: string | null;
  malformed: number; total: number; oldestAt: string | null;
  /** Strictly ordered, attributable timeline has reached beyond the requested start. */
  reachedWindowStart: boolean;
};
/** Cursor is a provider-supplied opaque token; never interpolate it into a path. */
export function parseFxTimeline(json: unknown, handle: string, startAt: string, nowIso: string): FxPage {
  if (isExcludedXWireHandle(handle)) throw new Error("X Wire source explicitly excluded");
  const data = rec(json);
  if (data.code !== 200 || !Array.isArray(data.results) || data.results.length > X_WIRE_PROVIDER_PAGE_SIZE)
    throw new Error("Unexpected X provider page");
  const oldestAt = data.results.reduce<string | null>((min, value) => {
    const date = published(rec(value)); return !date ? min : !min || date < min ? date : min;
  }, null);
  const posts: XWirePost[] = [];
  const orderedTimes:number[]=[];
  let ordered=true;
  let malformed = 0;
  for (const raw of data.results) {
    const row=rec(raw), author=rec(row.author);
    const screen=text(author.screen_name,20), id=text(row.id,25), date=published(row), body=text(row.text);
    // Reposts can carry their ORIGINAL author's historic timestamp rather
    // than the moment this account reposted them. They prove neither ordered
    // coverage nor a defect in the surrounding first-party post chronology.
    // Exclude them from both persistence and chronological proof.
    if(row.reposted_by)continue;
    // Only authenticated-to-handle, chronologically ordered original statuses
    // can prove the requested lookback was crossed. Large inversions,
    // malformed records and unsupported timestamps invalidate that proof.
    if(row.type!=="status" || screen.toLowerCase()!==handle.toLowerCase() ||
      !/^\d{6,25}$/.test(id) || !body || !date || Date.parse(date)>Date.parse(nowIso)+300_000) ordered=false;
    else {
      const stamp=Date.parse(date);
      if(orderedTimes.length && stamp>orderedTimes[orderedTimes.length-1]+TIMELINE_ORDER_JITTER_MS)ordered=false;
      orderedTimes.push(stamp);
    }
    if (date && Date.parse(date) < Date.parse(startAt)) continue;
    if (row.type !== "status" || screen.toLowerCase() !== handle.toLowerCase() ||
      !date || Date.parse(date) > Date.parse(nowIso) + 300_000 || !body) {malformed++;continue;}
    try {
      const normalized = normaliseXPostUrl("https://x.com/"+screen+"/status/"+id);
      const quote=rec(row.quote), qs=text(rec(quote.author).screen_name,20), qid=text(quote.id,25);
      let quoteUrl: string | null = null;
      try { if(qs && qid && !isExcludedXWireHandle(qs)) quoteUrl=normaliseXPostUrl("https://x.com/"+qs+"/status/"+qid).url; } catch { /* no invented quote */ }
      const photos=rec(row.media).photos;
      const images=Array.isArray(photos)?photos.map(p=>text(rec(p).url,600)).filter(v=>v.startsWith("https://")).slice(0,4):[];
      posts.push({id:normalized.postId,url:normalized.url,handle:screen,publishedAt:date,
        text:body,quoteUrl,images,attribution:"THIRD_PARTY_ONLY"});
    } catch {malformed++;}
  }
  const cursor=text(rec(data.cursor).bottom,2048);
  const reachedWindowStart=ordered && orderedTimes.length>0 && malformed===0 &&
    orderedTimes[orderedTimes.length-1] < Date.parse(startAt);
  return { posts, nextCursor:cursor || null, malformed,total:data.results.length,oldestAt,reachedWindowStart };
}

/** Use the earliest recoverable source gap as the next lookback anchor.
 * Older historical gaps remain visible, but cannot monopolise fresh source checks. */
export function xWireRecoveryAnchor(nowIso:string, lastCompleteAt:string|null,
 uncoveredBefore:string|null, recoveryHours=72, lastObservedAt:string|null=null):string|null {
 const now=Date.parse(nowIso), gap=uncoveredBefore?Date.parse(uncoveredBefore):NaN;
 if(!Number.isFinite(now)||!Number.isFinite(gap)||gap>now)return lastCompleteAt;
 const cap=recoveryHours*3_600_000;
 if(now-gap>cap){
  // Historical gaps older than the provider's recovery window cannot be
  // repaired by repeatedly rewinding a high-volume source for 72h. When its
  // last *completed* checkpoint is also stale, start the fresh overlap from a
  // previously validated observation instead. The old gap stays marked PARTIAL.
  const last=lastCompleteAt?Date.parse(lastCompleteAt):NaN;
  const seen=lastObservedAt?Date.parse(lastObservedAt):NaN;
  if((!Number.isFinite(last)||now-last>cap) &&
    Number.isFinite(seen)&&seen<=now&&now-seen<=cap)
    return new Date(seen).toISOString();
  return lastCompleteAt;
 }
 const last=lastCompleteAt?Date.parse(lastCompleteAt):NaN;
 return !Number.isFinite(last)||gap<last?new Date(gap).toISOString():lastCompleteAt;
}

/** Resuming never advances a full-coverage checkpoint until the cursor is exhausted. */
export function xWireRequestWindow(nowIso:string, lastCompleteAt:string|null,
  cursor:string|null, startAt:string|null, lookbackHours=2.5, overlapMinutes=30, recoveryHours=72):
  {startAt:string;cursor:string|null;resumed:boolean;gap:boolean} {
  const now=Date.parse(nowIso);
  if(!Number.isFinite(now))throw new Error("Invalid now");
  if(cursor && startAt && Number.isFinite(Date.parse(startAt))) {
    const age=(now-Date.parse(startAt))/3_600_000;
    if(age>=0 && age<=recoveryHours)return {
      startAt:new Date(startAt).toISOString(),cursor,resumed:true,gap:false,
    };
    // Resume tokens expire. Restart from the selected fresh observation anchor
    // (when it exists), rather than always rescanning 72 hours of old posts.
    // Preserve the gap flag: token expiry is not proof of historical coverage.
    const restarted=xWireRequestWindow(nowIso,lastCompleteAt,null,null,
      lookbackHours,overlapMinutes,recoveryHours);
    return {...restarted,cursor:null,resumed:false,gap:true};
  }
  const elapsed = lastCompleteAt ? (now-Date.parse(lastCompleteAt))/3_600_000 : lookbackHours;
  if(!Number.isFinite(elapsed)||elapsed < 0)throw new Error("Invalid last complete");
  const wanted=Math.max(lookbackHours,elapsed+(lastCompleteAt?overlapMinutes/60:0));
  return {startAt:new Date(now-Math.min(recoveryHours,wanted)*3_600_000).toISOString(),
    cursor:null,resumed:false,gap:wanted>recoveryHours};
}
export function xWireNextState(nextCursor:string|null, pagesRead:number, pageLimit:number) {
  if(!nextCursor)return {complete:true,nextCursor:null};
  if(pagesRead>=pageLimit)return {complete:false,nextCursor};
  return {complete:false,nextCursor};
}


/** A continuation proves the old window, not the timeline head at retry time.
 * Existing cursors have no stored head timestamp. The original request was
 * at least lookbackHours after its start, so that is the conservative bound.
 * Keep any previously proven checkpoint; never infer a later one from posts
 * found by search or from the retry invocation clock. */
export function xWireCompletionCheckpoint(nowIso:string,window:{startAt:string;resumed:boolean},previous:string|null,lookbackHours=2.5):string {
 const now=Date.parse(nowIso);
 if(!window.resumed)return nowIso;
 const start=Date.parse(window.startAt);
 const prior=Date.parse(previous||"");
 if(!Number.isFinite(now)||!Number.isFinite(start)||start>now||!Number.isFinite(lookbackHours)||lookbackHours<0)throw Error("Invalid X completion window");
 const safe=Math.min(now,start+lookbackHours*3_600_000);
 return new Date(Math.max(safe,Number.isFinite(prior)&&prior<=now?prior:0)).toISOString();
}
