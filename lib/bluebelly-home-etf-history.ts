import {expectedCompletedUsWeekdaySessionDay} from "./bluebelly-daily-report-session.ts";
import {activeListingHistoryStart} from "./bluebelly-equity-universe.ts";
import {scheduledUsEquityCloseHourET} from "./bluebelly-us-equity-trading-calendar.ts";

/** Bounded delayed secondary fallback for the existing homepage ETF tape only.
 * Replace a whole history; never splice providers or infer a missing close. */
export const XL_FALLBACK_ETFS = ["XLB","XLC","XLE","XLF","XLI","XLK","XLP","XLRE","XLU","XLV","XLY"] as const;
export const HOME_ETFS = ["SPY","RSP","QQQ","SMH","SOXX","GLD","UUP",...XL_FALLBACK_ETFS] as const;
export type HomeEtf = typeof HOME_ETFS[number];
// Frozen quant core: only these existing ETF routes receive deep daily history.
// Bounded five-year window, not a universe-wide maximum-history request.
export const QUANT_CORE_ETFS=["SPY","QQQ","SMH","IWM","GLD","XLK","XLE"] as const;
const isQuantCore=(symbol:string)=>(QUANT_CORE_ETFS as readonly string[]).includes(symbol);
export const QUANT_CORE_READY_BARS=1000;
const QUANT_CORE_HISTORY_DAYS=1830;
const QUANT_CORE_MAX_BARS=1500;
// Fixed public instrument list: 13 bond ETFs, DIA/IWM, and the verified successor REIT.
export const US_REPAIR_SYMBOLS=["VMRK","SGOV","USFR","SHY","IEF","TLH","TLT","TIP","AGG","GOVT","LQD","HYG","EDV","ZROZ","DIA","IWM"] as const;
// Public divergence ETF routes; reuse existing primary calls and repair budget.
export const DIVERGENCE_REPAIR_ETFS=["IGV","IWF","IWD","KRE","BKLN"] as const;
const REPAIR_EQUITIES=new Set<string>(["VMRK"]);
// These 15 ETFs recovered in production on 25 Nov. Route their existing
// primary request to that source, not a second polling lane.
export const PREFERRED_US_ETFS=[...US_REPAIR_SYMBOLS.filter(s=>!REPAIR_EQUITIES.has(s)),...DIVERGENCE_REPAIR_ETFS];
// Public, fixed research pilot. Never derive requests from owner holdings.
export const US_EQUITY_CANARY=["NVDA","AMD","AAPL","MSFT","TSLA","AVGO","MU","ORCL","CI","DELL","PWR","TTWO"] as const;
// Existing public equity routes, not new requests or owner-specific symbols.
export const PREFERRED_US_EQUITIES=["XOM","CVX","GRAB","BWXT","OKLO","SMR","ENPH","CRM","XYL","MOD","CEG","VST"] as const;
// Existing public canaries with repeat successful completed-session recovery in
// production on 29 Nov. Switch only their existing EXTRA_SPECS primary calls;
// base-only instruments remain in bounded recovery. No new polling lane.
export const PROMOTED_US_EQUITY_CANARIES=["AVGO","MU","ORCL","CI","DELL","PWR","TTWO"] as const;
export function preferUsEquitySecondaryPrimary(symbol:string):boolean{
 return symbol==="VMRK"||(PREFERRED_US_EQUITIES as readonly string[]).includes(symbol)
  ||(PROMOTED_US_EQUITY_CANARIES as readonly string[]).includes(symbol);
}
export const US_RECOVERY_BATCH_LIMIT=17;
export function planUsRecovery(behind:ReadonlySet<string>):string[]{
 // Preserve existing missing-instrument priority; only spend unused slots on the pilot.
 return [...US_REPAIR_SYMBOLS,...DIVERGENCE_REPAIR_ETFS,...US_EQUITY_CANARY,...PREFERRED_US_EQUITIES].filter(s=>behind.has(s)).slice(0,US_RECOVERY_BATCH_LIMIT);
}
const isEquityCanary=(symbol:string)=>(US_EQUITY_CANARY as readonly string[]).includes(symbol);
export type EtfBar = {time:number;close:number;open?:number;high?:number;low?:number;volume?:number};
type CloseBar={time:number;close:number};
const historyDay=(bar:CloseBar|undefined)=>bar?new Date(bar.time*1000).toISOString().slice(0,10):null;
/** Only one existing cached ETF route per core symbol; fresh short history is a
 * distinct gap from stale price. Never request a future completed session. */
export function homeHistoryNeedsRecovery(symbol:string,points:readonly CloseBar[],expected:string):boolean{
 const date=historyDay(points.at(-1));
 return !date||date<expected||(date===expected&&isQuantCore(symbol)&&points.length<QUANT_CORE_READY_BARS);
}
/** Replace a whole history. Same-session upgrade requires an exact cent match,
 * ready sample count and six adjacent completed sessions; no splice or price
 * promotion on source conflict. Existing stale-to-newer route stays intact. */
export function canReplaceHomeHistory(symbol:string,current:readonly CloseBar[],candidate:readonly CloseBar[],expected:string):boolean{
 const old=current.at(-1),next=candidate.at(-1),before=historyDay(old),after=historyDay(next);
 if(!next||!after||after>expected)return false;
 if(!old||!before||after>before)return true;
 if(after!==before||after!==expected||!isQuantCore(symbol)||current.length>=QUANT_CORE_READY_BARS||candidate.length<QUANT_CORE_READY_BARS||Math.abs(next.close-old.close)>.010000001)return false;
 const recent=new Set(candidate.slice(-6).map(historyDay));
 let t=next.time*1000;
 for(let n=0;n<6;t-=86400000){
  const d=new Date(t).toISOString().slice(0,10);
  if(scheduledUsEquityCloseHourET(d)===null)continue;
  if(!recent.has(d))return false;
  n++;
 }
 return true;
}
export function expectedHomeEtfSession(now:Date):string|null{
 // Allow 15 minutes after the scheduled close for daily-history publication.
 return expectedCompletedUsWeekdaySessionDay(new Date(now.getTime()-15*60000));
}
/** Ask through the next calendar date to accommodate an exclusive provider
 * end boundary; the admission ceiling stays the completed session. */
export function nasdaqCompletedHistoryBounds(now:Date,historyDays:number){
 const expected=expectedHomeEtfSession(now);
 if(!expected)throw Error("US session unavailable");
 const through=Date.parse(expected+"T00:00:00Z")/1000;
 return {start:new Date((through-historyDays*86400)*1000),end:new Date((through+86400)*1000),through};
}
export const US_EQUITY_CANARY_HISTORY_DAYS=1830;
const US_EQUITY_CANARY_MAX_BARS=1500;
// Extend only the 12 existing preferred-primary routes; the fallback canary
// retains its smaller payload and the same request/timeout budget.
export const US_PREFERRED_HISTORY_DAYS=3835;
const US_PREFERRED_MAX_BARS=3000;
function sessionChartUrl(symbol:string,now:Date,historyDays=365):string{
 const {through}=nasdaqCompletedHistoryBounds(now,historyDays);
 // A stable per-session key replaces a rolling range URL that could reuse
 // pre-close cached data. End is exclusive and includes the US close.
 return "https://query1.finance.yahoo.com/v8/finance/chart/"+symbol+"?period1="+(through-historyDays*86400)+"&period2="+(through+86400)+"&interval=1d";
}
export function usRepairChartUrl(symbol:string,now:Date):string{
 if(!([...US_REPAIR_SYMBOLS,...DIVERGENCE_REPAIR_ETFS] as readonly string[]).includes(symbol))throw Error("Repair symbol not allowlisted");
 return sessionChartUrl(symbol,now,isQuantCore(symbol)?QUANT_CORE_HISTORY_DAYS:365);
}
export function repairFailureCode(error:unknown):string{
 const m=error instanceof Error?error.message:"";
 if(error instanceof Error&&(error.name==="TimeoutError"||error.name==="AbortError"))return "TIMEOUT_OR_ABORT";
 if(/^Secondary repair HTTP (400|401|403|404|429|500|502|503|504)$/.test(m))return "HTTP_"+m.split(" ").at(-1);
 if(m==="ETF identity mismatch")return "IDENTITY_MISMATCH";
 if(m==="Invalid ETF daily history"||m==="Duplicate ETF daily session")return "INVALID_HISTORY";
 if(m==="Secondary ETF history is behind expected session")return "SESSION_BEHIND_OR_SPARSE";
 return "UNAVAILABLE";
}
function parseUsListedChart(payload:unknown,symbol:string,kind:"ETF"|"EQUITY",now:Date,allowLag:boolean,maxBars=400):EtfBar[]{
 const root=payload as {chart?:{error?:unknown;result?:Array<{
  meta?:{symbol?:string;currency?:string;instrumentType?:string;exchangeTimezoneName?:string};
  timestamp?:unknown;indicators?:{quote?:Array<{close?:unknown;open?:unknown;high?:unknown;low?:unknown;volume?:unknown}>};
 }>}}|null;
 const chart=root?.chart,record=chart?.result?.[0];
 if(chart?.error||chart?.result?.length!==1||!record||
  record.meta?.symbol!==symbol||record.meta.currency!=="USD"||
  record.meta.instrumentType!==kind||record.meta.exchangeTimezoneName!=="America/New_York")
  throw Error("ETF identity mismatch");
 const stamps=record.timestamp,closes=record.indicators?.quote?.[0]?.close;
 if(!Array.isArray(stamps)||!Array.isArray(closes)||stamps.length!==closes.length||
  stamps.length>maxBars)throw Error("Invalid ETF daily history");
 const expected=expectedHomeEtfSession(now);
 if(!expected)throw Error("US session unavailable");
 const dayFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",
  year:"numeric",month:"2-digit",day:"2-digit"});
 const byDay=new Map<string,EtfBar>();
 for(let i=0;i<stamps.length;i++){
  const stamp=stamps[i],close=closes[i];
  if(typeof stamp!=="number"||!Number.isFinite(stamp)||stamp<=0||stamp>+now/1000||
   typeof close!=="number"||!Number.isFinite(close)||close<=0)continue;
  const parts=dayFormat.formatToParts(new Date(stamp*1000));
  const p=(key:string)=>parts.find(x=>x.type===key)?.value??"";
  const day=p("year")+"-"+p("month")+"-"+p("day");
  if(day>expected||scheduledUsEquityCloseHourET(day)===null||(activeListingHistoryStart(symbol)??"")>day)continue;
  if(byDay.has(day))throw Error("Duplicate ETF daily session");
  const bar:EtfBar={time:Date.parse(day+"T00:00:00Z")/1000,close};
  // Preserve coherent OHLCV on equities and core ETF routes; never impute.
  if(kind==="EQUITY"||isQuantCore(symbol)){
   const q=record.indicators?.quote?.[0];
   const read=(series:unknown)=>Array.isArray(series)&&typeof series[i]==="number"&&Number.isFinite(series[i])?series[i] as number:null;
   const o=read(q?.open),h=read(q?.high),l=read(q?.low),v=read(q?.volume);
   if(o!==null&&h!==null&&l!==null&&l>0&&l<=Math.min(o,close)&&h>=Math.max(o,close))Object.assign(bar,{open:o,high:h,low:l});
   if(v!==null&&v>=0)bar.volume=v;
  }
  byDay.set(day,bar);
 }
 const bars=[...byDay.values()].sort((a,b)=>a.time-b.time);
 if(bars.length<6||(!allowLag&&new Date(bars.at(-1)!.time*1000).toISOString().slice(0,10)!==expected))
  throw Error("Secondary ETF history is behind expected session");
 return bars;
}
export function parseHomeEtfChart(payload:unknown,symbol:HomeEtf,now:Date):EtfBar[]{
 return parseUsListedChart(payload,symbol,"ETF",now,(XL_FALLBACK_ETFS as readonly string[]).includes(symbol),isQuantCore(symbol)?QUANT_CORE_MAX_BARS:400);
}
export async function fetchHomeEtfHistory(symbol:HomeEtf,now=new Date(),fetcher:typeof fetch=fetch){
 if(!HOME_ETFS.includes(symbol))throw Error("ETF not allowlisted");
 const core=isQuantCore(symbol);
 const response=await fetcher(sessionChartUrl(symbol,now,core?QUANT_CORE_HISTORY_DAYS:365),{
  headers:{accept:"application/json","user-agent":"Mozilla/5.0 Bluebelly Markets Monitor"},
  next:{revalidate:core?3600:900},signal:AbortSignal.timeout(8500)});
 if(!response.ok)throw Error("Secondary ETF history unavailable");
 return {points:parseHomeEtfChart(await response.json(),symbol,now),
  sourceName:"Yahoo Finance public daily chart (secondary; delayed)",
  sourceUrl:"https://finance.yahoo.com/quote/"+symbol+"/history/"};
}

/** Exact listing and completed-session validation; never splice histories or
 * admit arbitrary request-supplied instruments. */
export function parseUsRepairChart(payload:unknown,symbol:string,now:Date):EtfBar[]{
 if(!([...US_REPAIR_SYMBOLS,...DIVERGENCE_REPAIR_ETFS] as readonly string[]).includes(symbol))throw Error("Repair symbol not allowlisted");
 return parseUsListedChart(payload,symbol,REPAIR_EQUITIES.has(symbol)?"EQUITY":"ETF",now,false,isQuantCore(symbol)?QUANT_CORE_MAX_BARS:400);
}
async function fetchSessionChart(symbol:string,kind:"ETF"|"EQUITY",now:Date,budget:AbortSignal,fetcher:typeof fetch,revalidate:number,historyDays=365,maxBars=400){
 const response=await fetcher(sessionChartUrl(symbol,now,historyDays),{
  headers:{accept:"application/json","user-agent":"Mozilla/5.0 Bluebelly Markets Monitor"},
  next:{revalidate},signal:AbortSignal.any([budget,AbortSignal.timeout(8500)])});
 if(!response.ok)throw Error("Secondary repair HTTP "+response.status);
 const payload=await response.json();
 const points=parseUsListedChart(payload,symbol,kind,now,true,maxBars);
 const lastDay=new Date(points.at(-1)!.time*1000).toISOString().slice(0,10);
 const expected=expectedHomeEtfSession(now)!;
 if(Date.parse(expected+"T00:00:00Z")-Date.parse(lastDay+"T00:00:00Z")>7*86400000)throw Error("Secondary ETF history is behind expected session");
 return {points,sourceName:"Yahoo Finance public daily chart (secondary; delayed)",sourceUrl:"https://finance.yahoo.com/quote/"+symbol+"/history/"};
}

export async function fetchUsRepairHistory(symbol:string,now:Date,budget:AbortSignal,fetcher:typeof fetch=fetch,revalidate=3600){
 if(!([...US_REPAIR_SYMBOLS,...DIVERGENCE_REPAIR_ETFS] as readonly string[]).includes(symbol))throw Error("Repair symbol not allowlisted");
 return fetchSessionChart(symbol,REPAIR_EQUITIES.has(symbol)?"EQUITY":"ETF",now,budget,fetcher,revalidate,isQuantCore(symbol)?QUANT_CORE_HISTORY_DAYS:365,isQuantCore(symbol)?QUANT_CORE_MAX_BARS:400);
}
export async function fetchUsEquityCanaryHistory(symbol:string,now:Date,budget:AbortSignal,fetcher:typeof fetch=fetch,revalidate=3600){
 if(symbol!=="VMRK"&&!isEquityCanary(symbol)&&!(PREFERRED_US_EQUITIES as readonly string[]).includes(symbol))throw Error("Equity canary not allowlisted");
 // One existing request, longer history only for the already-proven equity pilot.
 const preferred=(PREFERRED_US_EQUITIES as readonly string[]).includes(symbol);
 const result=await fetchSessionChart(symbol,"EQUITY",now,budget,fetcher,revalidate,symbol==="VMRK"?365:preferred?US_PREFERRED_HISTORY_DAYS:US_EQUITY_CANARY_HISTORY_DAYS,symbol==="VMRK"?400:preferred?US_PREFERRED_MAX_BARS:US_EQUITY_CANARY_MAX_BARS);
 // A 1/3/5 session tracker must not silently treat missing sessions as observations.
 const recent=new Set(result.points.slice(-6).map(p=>new Date(p.time*1000).toISOString().slice(0,10)));
 let t=result.points.at(-1)!.time*1000;
 for(let n=0;n<6;t-=86400000){
  const day=new Date(t).toISOString().slice(0,10);
  if(scheduledUsEquityCloseHourET(day)===null)continue;
  if(!recent.has(day))throw Error("Secondary ETF history is behind expected session");
  n++;
 }
 return result;
}
