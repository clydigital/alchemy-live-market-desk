import test from "node:test";
import assert from "node:assert/strict";
import {projectPublicEquityCoverage,summarizePublicEquityCoverage} from "../lib/bluebelly-equity-coverage.ts";

test("summary counts reconcile to source-dated public projection and do not include instrument rows",()=>{
 const projection=projectPublicEquityCoverage([],new Date("2026-11-29T18:00:00Z"));
 const summary=summarizePublicEquityCoverage(projection,null);
 assert.equal(summary.contractVersion,"bluebelly-equity-coverage-summary/1");
 assert.equal(summary.sessionDates.unavailable,projection.coverage.tracked);
 assert.equal(summary.coverage.sourceDated,0);
 assert.equal(summary.monitorUpdatedAt,null);
 assert.equal("rows" in summary,false);
 const row=projection.rows[0];
 const mixed={...projection,rows:[{...row,status:"SOURCE_DATED" as const,asOf:"2026-11-27"},...projection.rows.slice(1)],coverage:{...projection.coverage,sourceDated:1,unavailable:projection.coverage.tracked-1}};
 const result=summarizePublicEquityCoverage(mixed,"2026-11-29T18:00:00Z");
 assert.equal(result.sessionDates["2026-11-27"],1);
 assert.equal(result.sessionDates.unavailable,projection.coverage.tracked-1);
 assert.equal(Object.values(result.sessionDates).reduce((a,b)=>a+b,0),result.coverage.tracked);
});
