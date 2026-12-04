import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {projectXWirePool} from "../lib/x-wire-pool-health.ts";
import {X_CORE_ROSTER} from "../lib/x-sweep-core.ts";
import {rankXWireMarketCandidates} from "../lib/x-wire-market-candidates.ts";
import {attachXWireResearchLeads} from "../lib/x-wire-scheduled-research-leads.ts";
import {blueDeskHostAccess} from "../lib/blue-desk-host.ts";
import type {ResearchRunInput} from "../lib/research-update.ts";

const now=new Date("2026-10-28T00:00:00Z");
const source=(handle:string,id:number,text:string,time="2026-10-27T23:05:00Z",
 status="discovery")=>({
 id:"211521000000000"+String(id).padStart(4,"0"),
 handle,url:"https://x.com/"+handle+"/status/"+"211521000000000"+String(id).padStart(4,"0"),
 publishedAt:time,text,images:[],quoteUrl:null,attribution:"THIRD_PARTY_ONLY",intakeStatus:status
});
const run:ResearchRunInput={runKey:"xwire-market",scheduleSlot:"morning",
 scheduledFor:now.toISOString(),items:[],sourceChecks:[],summary:"other sources"};
test("existing sources stay unique, new owners join and excluded handle stays blocked",()=>{
 assert.equal(X_CORE_ROSTER.length,15);
 assert.equal(X_CORE_ROSTER.filter(x=>x.handle==="KobeissiLetter").length,1);
 assert.equal(X_CORE_ROSTER.filter(x=>x.handle==="HormuzReport").length,1);
 assert.ok(X_CORE_ROSTER.some(x=>x.handle.toLowerCase()==="zerohedge"));
 assert.ok(X_CORE_ROSTER.some(x=>x.handle==="TGLetter"));
 assert.ok(X_CORE_ROSTER.some(x=>x.handle==="macropaperr"));
 assert.ok(!X_CORE_ROSTER.some(x=>["beginnertrades","bluekurtic"].includes(x.handle.toLowerCase())));
 assert.ok(X_CORE_ROSTER.some(x=>x.handle==="OddStats"));
 assert.equal(X_CORE_ROSTER.filter(x=>x.handle==="DrJStrategy").length,1);
 assert.equal(X_CORE_ROSTER.filter(x=>x.handle==="SaraEisen").length,1);
 assert.equal(X_CORE_ROSTER.filter(x=>x.handle==="LizAnnSonders").length,1);
 assert.ok(!X_CORE_ROSTER.some(x=>x.handle.toLowerCase()==="gordianknotdev"));
});
test("market-catalyst ranking covers Hormuz and yields, with social claims never promoted",()=>{
 const posts=[
  source("HormuzReport",1,"BREAKING: Hormuz tanker shipping rates surge after a reported oil terminal incident."),
  source("KobeissiLetter",2,"US Treasury 10-year yield climbs while the Fed FOMC weighs interest rate cuts."),
  source("HFI_Research",3,"Brent crude and diesel refinery margins tighten across the Gulf region."),
  source("FirstSquawk",4,"Semiconductor earnings and AI capex outlook revise higher this quarter."),
  source("Bluekurtic",5,"Ordinary non-market remarks without any data or catalyst today."),
  source("zerohedge",6,"Brent oil tanker market report."),
  source("macropaperr",11,"US equity stock market and Treasury yield cross-asset move; verify original data."),
  source("BeginnerTrades",12,"S&P 500 trading breadth and Nasdaq index technical trend; verify chart source."),
  source("OddStats",13,"S&P 500 market breadth statistics and Treasury yield changes; verify original data and calculation."),
  source("GordianKnotDev",9,"BREAKING: Brent oil tanker market report."),
  source("TGLetter",10,"Australian Red Cross emergency preparedness advises an emergency kit with bottled water; investigate original date."),
  source("HormuzReport",7,"Strait of Hormuz tanker shipping report.","2026-10-22T20:00:00Z"),
  source("HormuzReport",8,"Hormuz tanker shipping details.","2026-10-27T23:05:00Z","deferred"),
 ];
 const ranked=rankXWireMarketCandidates(posts as never,now);
 assert.ok(ranked.some(x=>x.post.handle==="HormuzReport"&&x.theme==="energy_shipping"));
 assert.ok(ranked.some(x=>x.post.handle==="KobeissiLetter"&&x.theme==="macro_rates_fx"));
 assert.ok(ranked.some(x=>x.theme==="equities_ai"));
 assert.ok(ranked.some(x=>x.post.handle==="zerohedge"));
 assert.ok(ranked.some(x=>x.post.handle==="macropaperr"));
 assert.ok(!ranked.some(x=>["BeginnerTrades","Bluekurtic"].includes(x.post.handle)));
 assert.ok(ranked.some(x=>x.post.handle==="OddStats"));
 assert.ok(ranked.some(x=>x.post.handle==="TGLetter"&&x.theme==="resilience_preparedness"));
 assert.ok(!ranked.some(x=>x.post.handle==="GordianKnotDev"));
 assert.ok(!ranked.some(x=>x.post.id===posts[12].id));
 assert.ok(!ranked.some(x=>x.post.id===posts[11].id));
 const out=attachXWireResearchLeads(run,{
  posts:posts as never,storageHealthy:true,
  accounts:X_CORE_ROSTER.map(x=>({handle:x.handle,status:"healthy"})) as never
 },now);
 assert.ok(out.items.length>=4);
 assert.ok(out.items.every(x=>x.sourceQuality===35 &&
   x.recommendedAction==="collect_evidence" && x.evidence?.length===0));
 assert.ok(out.items.every(x=>x.itemKey.startsWith("x-wire-lead:")));
 assert.ok(out.items.some(x=>x.publisher==="X/@HormuzReport"));
});
test("dedupe and bounded account and category diversification remain enforceable",()=>{
 const posts=Array.from({length:30},(_,i)=>source("KobeissiLetter",i+10,
 "Treasury yields and Fed rate decision could affect markets."));
 const ranked=rankXWireMarketCandidates([...posts,posts[0]] as never,now,100);
 assert.ok(ranked.length<=3);
 assert.equal(new Set(ranked.map(x=>x.post.id)).size,ranked.length);
});
test("public reader is narrowly whitelisted; raw owner Wire stays private",()=>{
 assert.equal(blueDeskHostAccess("/api/x-wire/discovery","bluebelly-desk.vercel.app"),"public");
 assert.equal(blueDeskHostAccess("/api/x-wire/discovery/","bluebelly-desk.vercel.app"),"blocked");
 assert.equal(blueDeskHostAccess("/api/x-wire/discovery","alchemy-blue-desk.vercel.app"),"blocked");
 assert.equal(blueDeskHostAccess("/owner/x-wire","bluebelly-desk.vercel.app"),"private");
 const route=readFileSync(new URL("../app/api/x-wire/discovery/route.ts",import.meta.url),"utf8");
 assert.match(route,/sourceQuality|discoveryOnly:true|verifiedMarketClaims:0/);
 const pool=readFileSync(new URL("../lib/x-wire-research-pool.ts",import.meta.url),"utf8");
 assert.match(route,/readXWireResearchPoolResult\(db,now\)/);
 assert.match(pool,/\.limit\(250\)/);
 assert.match(pool,/GordianKnotDev/);
 assert.match(route,/sourceMaterial:xWireSourceMaterial\(post\)/);
 assert.match(route,/\.slice\(0,240\)/);
 assert.match(route,/blueDeskHostAccess\(request\.nextUrl\.pathname,host\)/);
 assert.doesNotMatch(route,/getXWireDurable\(|\.rpc\(|\.upsert\(|\.insert\(|\.update\(|story_thesis_versions/);
});


test("MD1 discovery: account-ledger failure retains bounded leads without inventing coverage",()=>{
 const route=readFileSync(new URL("../app/api/x-wire/discovery/route.ts",import.meta.url),"utf8");
 assert.match(route,/Promise\.allSettled/);
 assert.match(route,/poolResult\.status==="rejected"/);
 assert.match(route,/registered:accountsRead\?checked\.length:null/);
 assert.match(route,/complete:accountsRead&&/);
 assert.match(route,/since===null&&accountsRead&&pool\.complete\?/);
 assert.match(route,/if\(delta\.error\)throw/);
 assert.match(route,/x_discovery_read_health/);
});

test("MD1 public discovery isolates failed post partitions, without implying complete coverage",()=>{
 const ok=(data:string[])=>({status:"fulfilled" as const,value:{data,error:null}});
 const failed={status:"fulfilled" as const,value:{data:null,error:{message:"private error"}}};
 const rejected={status:"rejected" as const,reason:new Error("private rejected")};
 assert.deepEqual(projectXWirePool([ok(["one"]),failed,rejected]),{rows:["one"],successfulPartitions:1,totalPartitions:3,complete:false});
 assert.deepEqual(projectXWirePool([ok([]),ok([]),ok([])]),{rows:[],successfulPartitions:3,totalPartitions:3,complete:true});
 assert.equal(projectXWirePool([failed,rejected,failed]).successfulPartitions,0);
 assert.ok(!JSON.stringify(projectXWirePool([ok(["one"]),failed,rejected])).includes("private error"));
 const route=readFileSync(new URL("../app/api/x-wire/discovery/route.ts",import.meta.url),"utf8");
 assert.match(route,/pool\.successfulPartitions===0/);
 assert.match(route,/complete:accountsRead&&pool\.complete&&[^\n]+fresh===X_CORE_ROSTER\.length/);
 assert.match(route,/sourcePoolComplete:pool\.complete/);
 const pool=readFileSync(new URL("../lib/x-wire-research-pool.ts",import.meta.url),"utf8");
 assert.match(pool,/if\(!result\.complete\)throw/);
});
