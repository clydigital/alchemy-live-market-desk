import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PREFERRED_US_EQUITIES,PROMOTED_US_EQUITY_CANARIES,US_EQUITY_CANARY,US_RECOVERY_BATCH_LIMIT,planUsRecovery,preferUsEquitySecondaryPrimary} from "../lib/bluebelly-home-etf-history.ts";
import {projectPublicEquityCoverage} from "../lib/bluebelly-equity-coverage.ts";
import type {MarketMonitorRow} from "../lib/market-monitor.ts";
import type {EquityEmaScan} from "../lib/bluebelly-equity-ema.ts";
const now=new Date("2026-11-29T14:00:00Z"),asOf="2026-11-27";
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("promote only existing extra-route public canaries, with unchanged recovery budget",()=>{
 assert.equal(PROMOTED_US_EQUITY_CANARIES.length,7);
 for(const s of PROMOTED_US_EQUITY_CANARIES){assert(US_EQUITY_CANARY.some(x=>x===s));assert(preferUsEquitySecondaryPrimary(s));}
 for(const s of PREFERRED_US_EQUITIES)assert(preferUsEquitySecondaryPrimary(s));
 for(const s of ["NVDA","AMD","AAPL","MSFT","TSLA","UNKNOWN"])assert(!preferUsEquitySecondaryPrimary(s));
 assert.equal(US_RECOVERY_BATCH_LIMIT,17);
 assert(planUsRecovery(new Set([...US_EQUITY_CANARY,...PREFERRED_US_EQUITIES])).length<=17);
 const market=source("lib/market-monitor.ts");
 assert(market.includes("preferredEquityPrimary(spec.providerSymbol)"));
 assert(market.includes("preferredEquityPrimary(symbol)"));
 assert(market.includes("AbortSignal.timeout(30000)"));
 assert(market.includes("AbortSignal.timeout(22000)"));
 assert(market.includes("mapLimit(EXPANDED_SPECS,8"));
});
const scan=(verified:boolean,frames:("D"|"W"|"M")[]):EquityEmaScan=>({
 asOf,method:"FIRST_CLOSE_EMA_ROLLING_CLOSE_POPULATION_SD",unavailable:[],
 recentSessionQuality:{status:verified?"VERIFIED":"MISSING_SESSIONS",expectedSession:asOf,missingSessions:verified?[]:["2026-11-25"],unexpectedSessions:[]},
 observations:frames.map(frame=>({frame,period:20,warmup:"READY",asOf,sampleCount:125})) as EquityEmaScan["observations"]
});
const row=(id:string,price:number,emaScan:EquityEmaScan|null,day=asOf):MarketMonitorRow=>({id,symbol:"XYL",frequency:"daily",asOf:day,last:price,currency:"USD",sourceUrl:"https://example.com/"+id,sourceName:"Fixture",emaScan}) as MarketMonitorRow;
const read=(rows:MarketMonitorRow[])=>projectPublicEquityCoverage(rows,now);
test("matching quote picks complete verified history as a whole regardless of input order",()=>{
 const weak=row("weak",95,scan(false,["D","W","M"])),daily=row("daily",95,scan(true,["D"])),deep=row("deep",95,scan(true,["D","W","M"]));
 for(const rows of [[weak,daily,deep],[deep,weak,daily]]){
  const p=read(rows),x=p.rows.find(r=>r.ticker==="XYL")!;
  assert.equal(x.sourceUrl,deep.sourceUrl);assert.equal(x.emaScan?.observations.length,3);
  assert.equal(p.quality!.verifiedUsTechnical!.find(r=>r.key==="M20")?.ready,1);
 }
});
test("latest price conflict fails closed, even if one history is better; older quote never replaces latest",()=>{
 const deep=row("deep",95,scan(true,["D","W","M"])),conflict=row("conflict",96,scan(true,["D"]));
 const p=read([deep,conflict]);assert.equal(p.rows.find(r=>r.ticker==="XYL")?.status,"MONITORED_UNAVAILABLE");assert.equal(p.quality!.usUnavailableReasons!.conflictingLatestPrice,1);assert.equal(p.quality!.verifiedUsTechnical!.find(r=>r.key==="M20")?.ready,0);
 const newer=row("newer",96,null),older=row("older",95,scan(true,["D","W","M"]),"2026-11-25");
 assert.equal(read([older,newer]).rows.find(r=>r.ticker==="XYL")?.sourceUrl,newer.sourceUrl);
});
test("endpoint records final projection and the real monitor clock, not another provider request",()=>{
 const route=source("app/api/markets/stocks/route.ts");
 assert(route.includes("bb_equity_projection_health"));assert(route.includes("monitorUpdatedAt=monitor.updatedAt"));
 assert.equal((route.match(/await getMarketMonitor\(\)/g)||[]).length,1);
});
