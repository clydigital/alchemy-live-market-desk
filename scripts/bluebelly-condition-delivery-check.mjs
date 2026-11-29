import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";

/** Check the actual anonymous SSR projection, not private raw records.
 * Unavailable observations are permitted, but must never show a directional
 * measured signal. This is delivery integrity, not independent source truth.
 */
export function verifyConditionDelivery(html, now=new Date()){
 assert.ok(html.includes('data-bluebelly-condition-board="source-dated-v1"'),"Missing public condition board");
 const wanted=["ai-semis","crude-oil","us-10y-yield","s-p-500-breadth","us-jobs-breadth","source-health"];
 const tags=[...html.matchAll(/<(?:article|a)\b[^>]*\bdata-condition="([^"]+)"[^>]*>/g)];
 const receipt=[];
 for(const id of wanted){
  const matches=tags.filter(m=>m[1]===id);
  assert.equal(matches.length,1,"Missing or duplicate condition "+id);
  const tag=matches[0][0],status=tag.match(/data-condition-status="([^"]+)"/)?.[1],tone=tag.match(/data-signal-tone="([^"]+)"/)?.[1];
  const label=tag.match(/aria-label="([^"]+)"/)?.[1]??"";
  assert.ok(["measured","partial","last_reported","unavailable"].includes(status),"Unknown status "+id);
  assert.ok(["improving","pressure","mixed","unknown"].includes(tone),"Unknown tone "+id);
  if(status!=="measured")assert.equal(tone,"unknown","Unmeasured card has direction: "+id);
  if(status==="measured"&&wanted.indexOf(id)<4){
   const stamp=label.match(/20\d{2}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?/)?.[0];
   assert.ok(stamp&&Number.isFinite(Date.parse(stamp))&&Date.parse(stamp)<=+now,"Measured observation lacks valid nonfuture date: "+id);
   assert.notEqual(tone,"unknown","Measured tape lacks direction: "+id);
   const start=matches[0].index;
   const end=html.indexOf("</article>",start);
   assert.ok(end>start,"Missing tape article closing tag "+id);
   const body=html.slice(start,end);
   assert.ok(body.includes("ORIGINAL DATA"),"Measured tape lacks original source link "+id);
   assert.ok(!body.includes("No comparable current change"),"Measured tape reports missing comparison "+id);
   if(id==="crude-oil"&&label.startsWith("BRENT FUTURES")){
    assert.ok(body.includes("BZ=F")&&body.includes("delayed quote")&&body.includes("vs prior close")&&body.includes("BZ%3DF"),"Brent quote provenance incomplete");
   }
  }
  receipt.push({id,status,tone,label});
 }
 return receipt;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const response=await fetch("https://bluebelly-desk.vercel.app/",{cache:"no-store",signal:AbortSignal.timeout(30000),redirect:"error"});
 assert.equal(response.status,200);
 const receipt=verifyConditionDelivery(await response.text());
 console.log(JSON.stringify({checkedAt:new Date().toISOString(),scope:"anonymous public rendering; not independent source freshness",receipt},null,2));
}
