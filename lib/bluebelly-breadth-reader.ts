import "server-only";
import {unstable_cache} from "next/cache";
import {expectedHomeEtfSession} from "./bluebelly-home-etf-history";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {BREADTH_HISTORY_URL,parseBreadthDailyDataset,REVIEWED_BREADTH_SEED,REVIEWED_BREADTH_PROXY_SNAPSHOT,parsePublishedSp500Breadth,parseCurrentBreadthTable,parseBreadthHistoricalTable,sourceDateFresh,type BreadthSeries} from "./bluebelly-breadth-dated";
const SOURCE_URL="https://www.thetrading.tools/stocks-above-moving-average";
const HISTORICAL=[
 ["S5FI","https://www.investing.com/indices/s-p-500-stocks-above-50-day-average-historical-data"],
 ["S5TH","https://www.investing.com/indices/sp-500-stocks-above-200-day-average-historical-data"],
] as const;
async function read(url:string){
 try{
  const response=await fetch(url,{headers:{accept:"text/html","user-agent":"Bluebelly-Market-Research/1.0"},cache:"no-store",signal:AbortSignal.timeout(7500)});
  return response.ok?await response.text():"";
 }catch{return "";}
}
async function authorizedResearchHistory():Promise<boolean>{
 try{
  const session=await createSupabaseServerClient();
  const {data:{user},error}=await session.auth.getUser();
  if(error||!user?.email)return false;
  const {data:access,error:denied}=await session.from("app_access_allowlist").select("email").eq("email",user.email.toLowerCase().trim()).eq("active",true).maybeSingle();
  return !denied&&Boolean(access);
 }catch{return false;}
}
async function readResearchHistory(now:Date){
 try{
  const r=await fetch(BREADTH_HISTORY_URL,{headers:{accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!r.ok)return [];
  const body=await r.text();
  if(body.length>10000000)return [];
  return parseBreadthDailyDataset(JSON.parse(body),now);
 }catch{return [];}
}
// Cache only parsed, public-source observations, not HTML or user session data.
const readPublicBreadthForSession=unstable_cache(async(session:string|null)=>{
 void session;
 const now=new Date();
 const [html,...history]=await Promise.all([read(SOURCE_URL),...HISTORICAL.map(([,url])=>read(url))]);
 return {
  freshProxy:parseCurrentBreadthTable(html,now)??parsePublishedSp500Breadth(html,now),
  freshHistory:HISTORICAL.map(([symbol,url],i)=>parseBreadthHistoricalTable(history[i],symbol,url,now)).filter((s):s is BreadthSeries=>s!==null),
 };
},["bluebelly-public-breadth-v3-session"],{revalidate:7200});
const readResearchBreadthForSession=unstable_cache(async(session:string|null)=>{
 void session;
 return readResearchHistory(new Date());
},["bluebelly-authorized-breadth-history-v2-session"],{revalidate:7200});

export async function getSourceDatedBreadth(includeResearchHistory=false):Promise<{series:BreadthSeries[];retrievalStatus:"refreshed"|"fallback"|"mixed";researchHistory?:boolean;publicSp500?:BreadthSeries}>{
 const now=new Date();
 const researchAllowed=includeResearchHistory&&await authorizedResearchHistory();
 const session=expectedHomeEtfSession(now);
 const [research,{freshProxy,freshHistory}]=await Promise.all([researchAllowed?readResearchBreadthForSession(session):Promise.resolve([] as BreadthSeries[]),readPublicBreadthForSession(session)]);
 const seeds=REVIEWED_BREADTH_PROXY_SNAPSHOT.filter(s=>sourceDateFresh(s.points.at(-1)!.date,now));
 const merged=new Map<string,BreadthSeries>();
 for(const series of [...REVIEWED_BREADTH_SEED,...seeds,...(freshProxy??[]),...freshHistory,...research]){
  const previous=merged.get(series.symbol);
  if(!previous||series.points.at(-1)!.date>=previous.points.at(-1)!.date)merged.set(series.symbol,series);
 }
 console.info(JSON.stringify({event:"bluebelly_shared_breadth_session_health",expected:session,publicSources:[...(freshProxy??[]),...freshHistory].map(s=>({symbol:s.symbol,day:s.points.at(-1)?.date??null,points:s.points.length,publicHeatmap5d:s.publicHeatmapChange5d??null})),selected:[...merged.values()].map(s=>({symbol:s.symbol,day:s.points.at(-1)?.date??null,points:s.points.length}))}));
 const publicSp500=freshProxy?.find(s=>s.symbol==="S5FI");
 if(research.length)return {publicSp500,series:[...merged.values()],retrievalStatus:"refreshed",researchHistory:true};
 if(freshProxy?.length||freshHistory.length)return {publicSp500,series:[...merged.values()],retrievalStatus:freshProxy?.length&&freshHistory.length===2?"refreshed":"mixed"};
 return {series:[...merged.values()],retrievalStatus:"fallback"};
}
