import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const page=readFileSync(new URL("../app/power-stack/page.tsx",import.meta.url),"utf8");
const panel=readFileSync(new URL("../components/blue-desk/PowerStackConditionsFirst.tsx",import.meta.url),"utf8");
test("conditions review stays inside owner-authenticated private snapshot gate",()=>{
 assert.match(page,/const ready = row\?\.legacy_source_retired === true && snapshotIsDated/);
 assert.match(page,/conditionsEdition,error:conditionsError\}=ready\s*\? await supabase\.from\("power_stack_intelligence_editions"\)/);
 assert.match(page,/\.eq\("owner_user_id",identity\.user\.id\)\.order\("edition_as_of",\{ascending:false\}\)/);
 assert.match(page,/\{ready\?<PowerStackConditionsFirst edition=\{conditionsEdition\}/);
 assert.doesNotMatch(panel,/createSupabase|fetch\(|dangerouslySetInnerHTML/);
});
test("dated conditions survive independently of interpretation or EMA state",()=>{
 assert.match(panel,/Object\.entries\(observations\)\.filter\(\(\[t\]\)=>validTicker\(t\)\)/);
 assert.match(panel,/obs\.observedLevels\?\?obs\.levels/);
 assert.match(panel,/Analyst interpretation · optional/);
 assert.match(panel,/Numeric level not recovered/);
 assert.match(panel,/Not a live quote/);
 assert.match(panel,/Prior|Previous/);
 assert.match(panel,/No mandatory EMA or framework pass/);
});
