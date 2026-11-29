import {getMarketMonitor} from "@/lib/market-monitor-public";
import {projectPublicEquityCoverage,summarizePublicEquityCoverage} from "@/lib/bluebelly-equity-coverage";

export const dynamic="force-dynamic";
export const revalidate=300;

/** Safe for cross-origin Power Stack research clients. No private account fields.
 * Only the curated identity universe can appear in responses, never arbitrary
 * client-supplied symbols or user watchlists.
 */
export async function GET(request?:Request){
 let rows:Awaited<ReturnType<typeof getMarketMonitor>>["rows"]=[];
 let monitorUpdatedAt:string|null=null;
 try{const monitor=await getMarketMonitor();rows=monitor.rows;monitorUpdatedAt=monitor.updatedAt;}
 catch(error){console.warn(JSON.stringify({event:"equity_coverage_source_unavailable",
  reason:error instanceof Error?error.message.slice(0,110):"UNAVAILABLE"}));}
 const projection={...projectPublicEquityCoverage(rows),monitorUpdatedAt};
 // Final receipt, after deduplication and admission; no individual prices,
 // private memberships, or extra network requests.
 console.info(JSON.stringify({event:"bb_equity_projection_health",monitorUpdatedAt,generatedAt:projection.generatedAt,coverage:projection.coverage,quality:projection.quality}));
 const summary=request?new URL(request.url).searchParams.get("summary")==="1":false;
 return Response.json(summary?summarizePublicEquityCoverage(projection,monitorUpdatedAt):projection,{headers:{
  "Cache-Control":"public, max-age=0, s-maxage=300, stale-while-revalidate=300",
  "Access-Control-Allow-Origin":"https://clydigital.github.io",
  "Vary":"Origin",
  "X-Content-Type-Options":"nosniff",
 }});
}
