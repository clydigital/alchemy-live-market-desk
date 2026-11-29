import { handleScheduledResearchAcquisition } from "@/lib/cron-research-acquisition-handler";
import { handleScheduledResearchIntelligence } from "@/lib/cron-research-intelligence-handler";
import { handleManualLiveTriggerWithDependencies } from "@/lib/manual-live-trigger";
import { getXWireDurable } from "@/lib/x-wire-durable";
import { scheduledSourceOnlyEnabled } from "@/lib/bluebelly-source-only-research";
import { handleManualStoryMaintenance } from "@/lib/manual-story-maintenance-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  return handleManualLiveTriggerWithDependencies(request, {
    acquisition: handleScheduledResearchAcquisition,
    intelligence: handleScheduledResearchIntelligence,
    maintenance: handleManualStoryMaintenance,
    xWireRetry: async () => {
      const headers = { "Cache-Control": "no-store" };
      if (!scheduledSourceOnlyEnabled(process.env) || process.env.NEXT_PUBLIC_RESEARCH_SCHEDULE_ENABLED !== "true") {
        return Response.json({ status: "disabled" }, { status: 503, headers });
      }
      // No canonical research acquisition or promotion. Use existing due-only
      // ledger claims, provider cooldowns and global network budget unchanged.
      const wire = await getXWireDurable({retryOnly:true});
      const receipt = { status: wire.storageHealthy ? "checked" : "unavailable", checkedAt: wire.retrievedAt,
        monitored: wire.accounts.length, healthy: wire.health.healthy,
        inaccessible: wire.health.inaccessible,
        attempted: wire.accounts.filter(a => Date.parse(a.attemptedAt) >= Date.parse(wire.retrievedAt)).length };
      console.info(JSON.stringify({event:"manual_x_wire_due_retry",...receipt}));
      return Response.json(receipt, {status: wire.storageHealthy ? 200 : 503, headers});
    },
  });
}
