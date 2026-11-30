import {scanEquityEma} from "../lib/bluebelly-equity-ema.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {planUsRecovery,US_REPAIR_SYMBOLS,US_EQUITY_CANARY,PREFERRED_US_ETFS,DIVERGENCE_REPAIR_ETFS,PREFERRED_US_EQUITIES,US_RECOVERY_BATCH_LIMIT,fetchUsEquityCanaryHistory} from "../lib/bluebelly-home-etf-history.ts";
test("reallocate existing 17-slot budget, preserve ETF fallback precedence",()=>{
 assert.equal(PREFERRED_US_ETFS.length,20);
 assert.deepEqual(DIVERGENCE_REPAIR_ETFS,["IGV","IWF","IWD","KRE","BKLN"]);
 assert.deepEqual(planUsRecovery(new Set(DIVERGENCE_REPAIR_ETFS)),[...DIVERGENCE_REPAIR_ETFS]);
 assert.equal(planUsRecovery(new Set([...US_REPAIR_SYMBOLS,...DIVERGENCE_REPAIR_ETFS,...US_EQUITY_CANARY])).length,US_RECOVERY_BATCH_LIMIT);
 assert.equal(US_EQUITY_CANARY.length,12);
 assert.deepEqual(planUsRecovery(new Set([...US_REPAIR_SYMBOLS,...US_EQUITY_CANARY])),[...US_REPAIR_SYMBOLS,US_EQUITY_CANARY[0]]);
 const available=planUsRecovery(new Set(["AVB","EQR","VMRK",...US_EQUITY_CANARY]));
 assert.equal(available.length,13);
 assert(available.length<=US_RECOVERY_BATCH_LIMIT);
 assert.deepEqual(available.slice(0,1),["VMRK"]);
});
test("equity canary exact listing and completed session, no arbitrary ticker requests",async()=>{
 const now=new Date("2026-11-25T22:00:00Z");
 const dates=["2026-11-18","2026-11-19","2026-11-20","2026-11-23","2026-11-24","2026-11-25"];
 const fixture={chart:{error:null,result:[{meta:{symbol:"NVDA",currency:"USD",instrumentType:"EQUITY",exchangeTimezoneName:"America/New_York"},timestamp:dates.map(d=>Date.parse(d+"T14:30:00Z")/1000),indicators:{quote:[{close:[90,91,92,93,94,95]}]}}]}};
 const fetcher=(async()=>new Response(JSON.stringify(fixture))) as typeof fetch;
 const row=await fetchUsEquityCanaryHistory("NVDA",now,AbortSignal.timeout(1000),fetcher);
 assert.equal(row.points.at(-1)?.close,95);
 assert.equal(new Date(row.points.at(-1)!.time*1000).toISOString().slice(0,10),"2026-11-25");
 await assert.rejects(()=>fetchUsEquityCanaryHistory("OTHER",now,AbortSignal.timeout(1000),fetcher));
 await assert.rejects(()=>fetchUsEquityCanaryHistory("AMD",now,AbortSignal.timeout(1000),fetcher));
});

test("five-year pilot uses one request and provides deep daily and weekly warmup",async()=>{
 const now=new Date("2026-11-25T22:00:00Z");
 const end=Date.parse("2026-11-25T14:30:00Z");
 const dates=Array.from({length:1820},(_,i)=>new Date(end-(1819-i)*86400000)).filter(d=>d.getUTCDay()!==0&&d.getUTCDay()!==6);
 const fixture={chart:{error:null,result:[{meta:{symbol:"NVDA",currency:"USD",instrumentType:"EQUITY",exchangeTimezoneName:"America/New_York"},timestamp:dates.map(d=>+d/1000),indicators:{quote:[{close:dates.map((_,i)=>100+i/100)}]}}]}};
 let calls=0;
 const fetcher=(async(url:URL|string|Request)=>{
  calls++;
  const u=new URL(String(url));
  assert.equal(Number(u.searchParams.get("period2"))-Number(u.searchParams.get("period1")),1831*86400);
  return new Response(JSON.stringify(fixture));
 }) as typeof fetch;
 const row=await fetchUsEquityCanaryHistory("NVDA",now,AbortSignal.timeout(1000),fetcher);
 assert.equal(calls,1);
 const scan=scanEquityEma(row.points,"America/New_York",now)!;
 assert.equal(scan.observations.find(o=>o.frame==="D"&&o.period===200)?.warmup,"READY");
 assert.equal(scan.observations.find(o=>o.frame==="W"&&o.period===50)?.warmup,"READY");
 assert.notEqual(scan.observations.find(o=>o.frame==="M"&&o.period===50)?.warmup,"READY");
});
test("canary rejects a missing recent scheduled session",async()=>{
 const now=new Date("2026-11-25T22:00:00Z");
 const dates=["2026-11-17","2026-11-18","2026-11-19","2026-11-20","2026-11-24","2026-11-25"];
 const fixture={chart:{error:null,result:[{meta:{symbol:"NVDA",currency:"USD",instrumentType:"EQUITY",exchangeTimezoneName:"America/New_York"},timestamp:dates.map(d=>Date.parse(d+"T14:30:00Z")/1000),indicators:{quote:[{close:[90,91,92,93,94,95]}]}}]}};
 const fetcher=(async()=>new Response(JSON.stringify(fixture))) as typeof fetch;
 await assert.rejects(()=>fetchUsEquityCanaryHistory("NVDA",now,AbortSignal.timeout(1000),fetcher),/behind expected session/);
});

test("expanded preferred equities use existing bounded fallback slots",()=>{
 assert.equal(PREFERRED_US_EQUITIES.length,12);
 assert.equal(new Set([...US_EQUITY_CANARY,...PREFERRED_US_EQUITIES]).size,24);
 const plan=planUsRecovery(new Set([...US_EQUITY_CANARY,...PREFERRED_US_EQUITIES]));
 assert.equal(plan.length,17);
 assert.deepEqual(plan.slice(0,12),[...US_EQUITY_CANARY]);
 assert(plan.includes("XOM"));
});

test("preferred primary history reaches W100 and M20 warmup in the same bounded request",async()=>{
 const now=new Date("2026-11-25T22:00:00Z"),end=Date.parse("2026-11-25T14:30:00Z");
 const dates=Array.from({length:3830},(_,i)=>new Date(end-(3829-i)*86400000)).filter(d=>d.getUTCDay()!==0&&d.getUTCDay()!==6);
 const fixture={chart:{error:null,result:[{meta:{symbol:"XOM",currency:"USD",instrumentType:"EQUITY",exchangeTimezoneName:"America/New_York"},timestamp:dates.map(d=>+d/1000),indicators:{quote:[{close:dates.map((_,i)=>100+i/100)}]}}]}};
 let calls=0;
 const fetcher=(async(url:URL|string|Request)=>{
  calls++;
  const u=new URL(String(url));
  assert.equal(Number(u.searchParams.get("period2"))-Number(u.searchParams.get("period1")),3836*86400);
  return new Response(JSON.stringify(fixture));
 }) as typeof fetch;
 const row=await fetchUsEquityCanaryHistory("XOM",now,AbortSignal.timeout(1000),fetcher);
 assert.equal(calls,1);assert(row.points.length<3000);
 const scan=scanEquityEma(row.points,"America/New_York",now)!;
 for(const [frame,period] of [["W",100],["M",20]] as const)assert.equal(scan.observations.find(o=>o.frame===frame&&o.period===period)?.warmup,"READY");
 assert.notEqual(scan.observations.find(o=>o.frame==="W"&&o.period===200)?.warmup,"READY");
 assert.notEqual(scan.observations.find(o=>o.frame==="M"&&o.period===50)?.warmup,"READY");
});

test("core ETF history uses bounded deep window and admits only matched completed-session upgrades",async()=>{
 const {fetchHomeEtfHistory,fetchUsRepairHistory,homeHistoryNeedsRecovery,canReplaceHomeHistory,QUANT_CORE_ETFS}=await import("../lib/bluebelly-home-etf-history.ts");
 const now=new Date("2026-11-25T22:00:00Z"),end=Date.parse("2026-11-25T14:30:00Z");
 const {scheduledUsEquityCloseHourET}=await import("../lib/bluebelly-us-equity-trading-calendar.ts");
 const dates=Array.from({length:1820},(_,i)=>new Date(end-(1819-i)*86400000)).filter(d=>scheduledUsEquityCloseHourET(d.toISOString().slice(0,10))!==null);
 assert.equal(QUANT_CORE_ETFS.length,7);
 for(const symbol of ["SPY","IWM"] as const){
  const close=dates.map((_,i)=>100+i/100);
  const fixture={chart:{error:null,result:[{meta:{symbol,currency:"USD",instrumentType:"ETF",exchangeTimezoneName:"America/New_York"},timestamp:dates.map(d=>+d/1000),indicators:{quote:[{close,open:close,high:close.map(v=>v+1),low:close.map(v=>v-1)}]}}]}};
  let calls=0;
  const fetcher=(async(url:URL|string|Request)=>{calls++;const u=new URL(String(url));assert.equal(Number(u.searchParams.get("period2"))-Number(u.searchParams.get("period1")),1831*86400);return new Response(JSON.stringify(fixture));}) as typeof fetch;
  const row=symbol==="SPY"?await fetchHomeEtfHistory(symbol,now,fetcher):await fetchUsRepairHistory(symbol,now,AbortSignal.timeout(1000),fetcher);
  assert.equal(calls,1);
  assert(row.points.length>=1000&&row.points.length<=1500);
  assert.equal(row.points.at(-1)?.open,row.points.at(-1)?.close);
  assert.equal(scanEquityEma(row.points,"America/New_York",now)?.observations.find(o=>o.frame==="D"&&o.period===200)?.warmup,"READY");
  const short=row.points.slice(-260),expected="2026-11-25";
  assert(homeHistoryNeedsRecovery(symbol,short,expected));
  assert(!homeHistoryNeedsRecovery(symbol,row.points,expected));
  assert(!homeHistoryNeedsRecovery("XLP",short,expected));
  assert(canReplaceHomeHistory(symbol,short,row.points,expected));
  assert(!canReplaceHomeHistory(symbol,short,row.points.slice(-500),expected));
  const conflict=row.points.map((v,i)=>i===row.points.length-1?{...v,close:v.close+1}:v);
  assert(!canReplaceHomeHistory(symbol,short,conflict,expected));
  assert(!canReplaceHomeHistory(symbol,short,row.points.filter((_,i)=>i!==row.points.length-3),expected));
  assert(!canReplaceHomeHistory(symbol,short,row.points.slice(0,-1),expected));
  assert(!canReplaceHomeHistory(symbol,short,row.points,"2026-11-24"));
 }
});
