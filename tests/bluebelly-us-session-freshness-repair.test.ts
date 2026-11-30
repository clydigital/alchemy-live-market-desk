import test from "node:test";
import assert from "node:assert/strict";
import {expectedHomeEtfSession,parseUsRepairChart,US_REPAIR_SYMBOLS,nasdaqCompletedHistoryBounds,usRepairChartUrl,repairFailureCode,fetchUsRepairHistory} from "../lib/bluebelly-home-etf-history.ts";
import {scanEquityEma} from "../lib/bluebelly-equity-ema.ts";
import {projectPublicEquityCoverage} from "../lib/bluebelly-equity-coverage.ts";
import type {MarketMonitorRow} from "../lib/market-monitor.ts";
const now=new Date("2026-11-25T21:30:00Z");
const dates=["2026-11-18","2026-11-19","2026-11-20","2026-11-23","2026-11-24","2026-11-25"];
const payload=(symbol:string,kind:string)=>({chart:{error:null,result:[{meta:{symbol,currency:"USD",instrumentType:kind,exchangeTimezoneName:"America/New_York"},timestamp:dates.map(d=>Date.parse(d+"T14:30:00Z")/1000),indicators:{quote:[{close:[90,91,92,93,94,95]}]}}]}});
test("bounded repair accepts exact completed US listing and kind, refuses stale data",()=>{assert.equal(US_REPAIR_SYMBOLS.length,16);assert.equal(parseUsRepairChart(payload("VMRK","EQUITY"),"VMRK",now).at(-1)?.close,95);assert.equal(parseUsRepairChart(payload("TLT","ETF"),"TLT",now).length,6);assert.throws(()=>parseUsRepairChart(payload("VMRK","ETF"),"VMRK",now));assert.throws(()=>parseUsRepairChart(payload("NVDA","EQUITY"),"NVDA",now));assert.throws(()=>parseUsRepairChart(payload("TLT","ETF"),"TLT",new Date("2026-11-25T20:30:00Z")));});
test("US close and Thanksgiving use same official session gate as EMA",()=>{assert.equal(expectedHomeEtfSession(now),"2026-11-25");const bars=parseUsRepairChart(payload("VMRK","EQUITY"),"VMRK",now);assert.equal(scanEquityEma(bars,"America/New_York",now)?.asOf,"2026-11-25");assert.equal(expectedHomeEtfSession(new Date("2026-11-26T23:00:00Z")),"2026-11-25");});
test("source-dated US lag remains visible but is not current; future bars fail closed",()=>{const row={symbol:"NVDA",frequency:"daily",asOf:"2026-11-24",last:155,currency:"USD",sourceName:"Example",sourceUrl:"https://example.com"} as MarketMonitorRow;const read=(r:MarketMonitorRow)=>projectPublicEquityCoverage([r],now).rows.find(s=>s.ticker==="NVDA")!;assert.equal(read(row).sessionFreshness,"BEHIND_US_SESSION");assert.equal(read({...row,asOf:"2026-11-25"}).sessionFreshness,"LATEST_COMPLETED_US_SESSION");assert.equal(read({...row,asOf:"2026-11-26"}).status,"MONITORED_UNAVAILABLE");});

test("provider end date covers completed session, admission ceiling does not move",()=>{const b=nasdaqCompletedHistoryBounds(now,365);assert.equal(b.end.toISOString().slice(0,10),"2026-11-26");assert.equal(b.through,Date.parse("2026-11-25T00:00:00Z")/1000);const u=usRepairChartUrl("TLT",now);assert.equal(u,usRepairChartUrl("TLT",new Date("2026-11-26T12:00:00Z")));assert.notEqual(u,usRepairChartUrl("TLT",new Date("2026-11-24T22:00:00Z")));assert.throws(()=>usRepairChartUrl("BAD",now));});
test("repair exposes safe diagnostics and preserves dated prior-session history without relabelling",async()=>{const stale=payload("VMRK","EQUITY");stale.chart.result[0].timestamp.pop();stale.chart.result[0].indicators.quote[0].close.pop();stale.chart.result[0].timestamp.unshift(Date.parse("2026-11-17T14:30:00Z")/1000);stale.chart.result[0].indicators.quote[0].close.unshift(89);const fetcher=(async()=>new Response(JSON.stringify(stale))) as typeof fetch;const r=await fetchUsRepairHistory("VMRK",now,AbortSignal.timeout(1000),fetcher);assert.equal(new Date(r.points.at(-1)!.time*1000).toISOString().slice(0,10),"2026-11-24");assert.equal(repairFailureCode(Error("Secondary repair HTTP 429")),"HTTP_429");assert.equal(repairFailureCode(Error("sensitive upstream body")),"UNAVAILABLE");});

test("retired AVB and EQR cannot consume repair calls, and successor history starts at listing",async()=>{
 const {findStockIdentity,RETIRED_US_LISTINGS}=await import("../lib/bluebelly-equity-universe.ts");
 const {fetchUsEquityCanaryHistory,preferUsEquitySecondaryPrimary,planUsRecovery}=await import("../lib/bluebelly-home-etf-history.ts");
 const {parseLongEquityHistory}=await import("../lib/bluebelly-equity-long-history.ts");
 assert.equal(findStockIdentity("AVB"),undefined);assert.equal(findStockIdentity("EQR"),undefined);
 const spec=findStockIdentity("VMRK")!;assert.equal(spec.exchange,"NYSE");assert.equal(RETIRED_US_LISTINGS.AVB.successor,"VMRK");
 assert.deepEqual(planUsRecovery(new Set(["AVB","EQR","VMRK"])),["VMRK"]);
 assert.equal(preferUsEquitySecondaryPrimary("VMRK"),true);
 const fixture=payload("VMRK","EQUITY");
 fixture.chart.result[0].timestamp.unshift(Date.parse("2026-08-17T14:30:00Z")/1000);
 fixture.chart.result[0].indicators.quote[0].close.unshift(1);
 assert.equal(parseUsRepairChart(fixture,"VMRK",now).length,6);
 assert.equal(parseLongEquityHistory(fixture,spec,now).length,6);
 let requests=0;
 const fetcher=(async(url:URL|string|Request)=>{
  requests++;assert.match(String(url),/chart\/VMRK\?/);
  return new Response(JSON.stringify(fixture));
 }) as typeof fetch;
 assert.equal((await fetchUsEquityCanaryHistory("VMRK",now,AbortSignal.timeout(1000),fetcher)).points.length,6);
 await assert.rejects(()=>fetchUsRepairHistory("AVB",now,AbortSignal.timeout(1000),fetcher));
 await assert.rejects(()=>fetchUsRepairHistory("EQR",now,AbortSignal.timeout(1000),fetcher));
 assert.equal(requests,1);
});

test("new divergence ETFs require exact listing identity and completed session",()=>{for(const symbol of ["IGV","IWF","IWD","KRE","BKLN"]){assert.equal(parseUsRepairChart(payload(symbol,"ETF"),symbol,now).length,6);assert.throws(()=>parseUsRepairChart(payload(symbol,"EQUITY"),symbol,now));assert.throws(()=>parseUsRepairChart(payload("SPY","ETF"),symbol,now));}});
