import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {packMarketPayload,unpackMarketPayload} from "../lib/market-payload-codec.ts";
test("multi-megabyte realistic market history fits cache without losing a point, metadata or timestamp",()=>{
 const value=Array.from({length:48},(_,i)=>({symbol:"S"+i,sourceUrl:"https://example.com/"+i,sourceUpdatedAt:"2026-11-27",points:Array.from({length:2600},(_,j)=>({time:1600000000+j*86400,close:Math.round((100+i+j*.02+Math.sin(j+i))*100)/100,open:null}))}));
 const raw=Buffer.byteLength(JSON.stringify(value));
 assert(raw>4_000_000);
 const packed=packMarketPayload(value);
 assert(Buffer.byteLength(JSON.stringify(packed))<1_900_000);
 assert.deepEqual(unpackMarketPayload(packed),value);
});
test("existing JSON semantics and malformed compressed data",()=>{
 const value={missing:undefined,unknown:null,zero:0,empty:[],unicode:"水",nonFinite:NaN};
 assert.deepEqual(unpackMarketPayload(packMarketPayload(value)),JSON.parse(JSON.stringify(value)));
 assert.throws(()=>unpackMarketPayload("invalid"));
});
test("large market caches retain existing session scopes and TTLs",()=>{
 const src=readFileSync(new URL("../lib/market-monitor.ts",import.meta.url),"utf8");
 assert.match(src,/loadExtrasForSession = cacheMarketPayload/);
 assert.match(src,/market-monitor-extras-v16-packed", EXTRA_REVALIDATE/);
 assert.match(src,/expanded-daily-equities-v8-packed",3600/);
 assert.match(src,/targeted-us-repair-v8-packed",3600/);
 assert.match(src,/local-daily-shares-v3-packed",60\*60\*6/);
 assert.match(src,/cacheMarketPayload\(loadMarketMonitor, "alchemy-cross-asset-market-monitor-v18-packed", 300\)/);
});
