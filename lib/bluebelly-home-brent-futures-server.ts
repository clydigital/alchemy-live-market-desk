import "server-only";
import {unstable_cache} from "next/cache";
import {conditionBrentFuturesRow} from "./bluebelly-market-conditions-read";
// One fixed public instrument, no private quote reader, no added scheduler.
// 1-day chart prior close is kept separate from physical EIA spot history.
const read=unstable_cache(async()=>{
 try{
  const r=await fetch("https://query1.finance.yahoo.com/v8/finance/chart/BZ%3DF?range=1d&interval=5m",{
   headers:{accept:"application/json","user-agent":"Mozilla/5.0 Bluebelly Markets Monitor"},
   cache:"no-store",signal:AbortSignal.timeout(6500)
  });
  return r.ok?conditionBrentFuturesRow(await r.json(),new Date()):null;
 }catch{return null}
},["bb-public-home-brent-futures-v1"],{revalidate:300});
export async function readPublicHomeBrentFutures(){return read().catch(()=>null)}
