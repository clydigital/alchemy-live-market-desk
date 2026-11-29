import { pingProviderAcceptance } from "@/lib/provider-acceptance-heartbeat";
import { acceptsResearchAuthorization } from "@/lib/research-auth";
import { providerAcceptanceReceipt } from "@/lib/provider-acceptance";
import { fetchBeaSnapshot } from "@/lib/providers/bea";
import { readFredSeries } from "@/lib/providers/fred-api-v1";
import { readFmpRecords } from "@/lib/providers/fmp-rest";
import {refreshTechnicalPilot} from "@/lib/providers/twelve-data-ema-history";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Vercel Cron supplies CRON_SECRET; no client, model, or canonical write. */
export async function GET(request: Request) {
  if (!acceptsResearchAuthorization(request.headers.get("authorization"), [process.env.CRON_SECRET])) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const from = now.toISOString().slice(0, 10);
  const to = new Date(now.getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const [nominal10Y, breakeven10Y, earningsCalendar, bea] = await Promise.all([
    readFredSeries("DGS10", { limit: 3 }),
    readFredSeries("T10YIE", { limit: 3 }),
    readFmpRecords({ endpoint: "earnings-calendar", from, to }),
    fetchBeaSnapshot(process.env.BEA_API_KEY),
  ]);
  // Only inspect *presence* in this server process. Never echo keys or
  // confuse the project-level inventory with team Shared Environment Variables.
  const visible = (...names: string[]) => names.some(name => Boolean(process.env[name]?.trim()));
  const receipt = providerAcceptanceReceipt({
    runtimeKeys: {
      fred: visible("FRED_API", "FRED_API_KEY"),
      fmp: visible("FMP_API", "FMP_API_KEY"),
      bea: visible("BEA_API_KEY"),
    },
    at: now.toISOString(), nominal10Y, breakeven10Y, earningsCalendar, bea,
  });
  console.info(JSON.stringify(receipt));
  // Independently bounded, private technical-history acceptance pilot. Do not change original health response.
  if(process.env.TWELVEDATA_API_KEY){
    try{const technical=await refreshTechnicalPilot(now);console.info(JSON.stringify({event:"ema_sd_pilot_coverage",...technical}));}
    catch{console.warn(JSON.stringify({event:"ema_sd_pilot_unavailable"}));}
  }
  const ready = nominal10Y.state === "ready" && breakeven10Y.state === "ready"
    && earningsCalendar.state === "ready" && bea.state === "ready";
  // Send only after the existing authorised provider-acceptance receipt.
  // A completed check may report provider failures; the heartbeat measures job execution only.
  const heartbeat = await pingProviderAcceptance(process.env.HEALTHCHECKS_PROVIDER_ACCEPTANCE_URL);
  console.info(JSON.stringify({event:"provider_acceptance_heartbeat",status:heartbeat,providerReady:ready}));
  return Response.json(receipt, {
    status: ready ? 200 : 502,
    headers: { "Cache-Control": "no-store" },
  });
}
