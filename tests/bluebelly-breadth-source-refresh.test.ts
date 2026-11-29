import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {parsePublishedSp500Breadth,calculateBreadthRow,calculateHomeBreadthRow,parsePublicSp500Heatmap5d,parseCurrentBreadthTable,parseBreadthHistoricalTable,parseBreadthDailyDataset,REVIEWED_BREADTH_PROXY_SNAPSHOT} from "../lib/bluebelly-breadth-dated.ts";

const now=new Date("2026-11-04T10:00:00Z");
const fixture=(date="Nov 03, 2026",short="65.9% +5.5 / 5d",long="61.5% +2.4 / 5d")=>
  "<main><h2>All US Stocks: % Above Moving Averages</h2><div>50d · Swing 40.0% +4.2 / 5d</div><h2>S&amp;P 500 Members: % Above the 50 &amp; 200-Day Averages vs SPY</h2><div>10d · Timing 64.5% +0.8 / 5d</div><div>50d · Swing @SHORT@</div><div>100d · Trend 60.0% +6.1 / 5d</div><div>200d · Regime @LONG@</div><p>Latest · @DATE@ · SPY $754.35</p><h2>Nasdaq-100 Members: % Above the 50 &amp; 200-Day Averages vs QQQ</h2><div>50d · Swing 49.0% -4.0 / 5d</div></main>".replace("@DATE@",date).replace("@SHORT@",short).replace("@LONG@",long);

test("reads current-member S&P series, not the all-US or Nasdaq figures",()=>{
  const rows=parsePublishedSp500Breadth(fixture(),now);
  assert.deepEqual(rows?.map(r=>[r.symbol,r.points[0].value,r.reportedChange5d]),
    [["S5FI",65.9,5.5],["S5TH",61.5,2.4]]);
  const row=calculateBreadthRow("S5FI","50D",rows?.[0],now);
  assert.equal(row.last,65.9);
  assert.equal(row.change5d,5.5);
  assert.equal(row.change,null);
  assert.equal(row.change3d,null);
  assert.match(row.sourceName,/proxy/);
});
test("rejects stale, future, impossible and unscoped source observations",()=>{
  assert.equal(parsePublishedSp500Breadth(fixture("Oct 30, 2026"),new Date("2026-11-05T12:00:00Z")),null);
  assert.equal(parsePublishedSp500Breadth(fixture("Nov 09, 2026"),now),null);
  assert.equal(parsePublishedSp500Breadth(fixture("Nov 03, 2026","101.0% +5.5 / 5d"),now),null);
  assert.equal(parsePublishedSp500Breadth(fixture("Nov 03, 2026","65.9% +90.0 / 5d"),now),null);
  assert.equal(parsePublishedSp500Breadth(fixture().replace("S&amp;P 500 Members:","All Stocks:"),now),null);
  assert.equal(parsePublishedSp500Breadth(fixture("Nov 03, 2026","65.9% +5.5 / 5d","61.5%"),now),null);
});
test("uses bounded 2-hour refresh with explicit unavailable fallback",()=>{
  const reader=readFileSync(new URL("../lib/bluebelly-breadth-reader.ts",import.meta.url),"utf8");
  assert.match(reader,/thetrading\.tools\/stocks-above-moving-average/);
  assert.match(reader,/investing\.com/);
  assert.match(reader,/retrievalStatus:"fallback"/);
  assert.match(reader,/revalidate:7200/);
});

test("new upstream table maps the exact named universes and rejects stale data",()=>{
 const date=new Date("2026-11-24T08:00:00Z");
 const html='<p>Updated daily after close · as of 2026-11-23</p><table><tr><th>% above their</th><th>All US Stocks</th><th>S&amp;P 500 Members</th><th>Nasdaq-100 Members</th><th>Russell 2000-Style Stocks</th></tr><tr><td>50-Day average · Swing</td><td>28.6%</td><td>52.3%</td><td>42.0%</td><td>29.4%</td></tr><tr><td>100-Day average · Trend</td><td>25.1%</td><td>46.3%</td><td>40%</td><td>25.4%</td></tr><tr><td>200-Day average · Regime</td><td>31.2%</td><td>52.8%</td><td>43.4%</td><td>34.0%</td></tr></table>';
 const rows=parseCurrentBreadthTable(html,date)!;
 assert.equal(rows.length,7);
 assert.equal(rows.find(r=>r.symbol==="S5FI")?.points[0].value,52.3);
 assert.equal(rows.find(r=>r.symbol==="NDFI")?.points[0].value,42);
 assert.match(rows.find(r=>r.symbol==="R2FI")!.sourceName,/proxy/);
 assert.equal(parseCurrentBreadthTable(html,new Date("2026-12-01")),null);
 assert.equal(calculateBreadthRow("S5FI","breadth",REVIEWED_BREADTH_PROXY_SNAPSHOT[0],date).last,52.3);
});
test("historical fallback uses daily closing levels, never relative percentage returns",()=>{
 const html='<table><tr><th>Date</th><th>Price</th><th>Open</th><th>Change %</th></tr><tr><td>Nov 23, 2026</td><td>52.28</td><td>49.70</td><td>+22.32%</td></tr><tr><td>Nov 20, 2026</td><td>42.74</td><td>50.00</td><td>-10%</td></tr></table>';
 const date=new Date("2026-11-24T08:00:00Z");
 const s=parseBreadthHistoricalTable(html,"S5FI","https://www.investing.com/indices/s-p-500-stocks-above-50-day-average-historical-data",date)!;
 assert.equal(s.points.length,2);
 assert.equal(calculateBreadthRow("S5FI","breadth",s,date).change,9.54);
});

test("daily downloadable source yields exact 1/3/5-session percentage-point moves",()=>{
 const dates=["2026-11-16","2026-11-17","2026-11-18","2026-11-19","2026-11-20","2026-11-23"];
 const now=new Date("2026-11-24T08:00:00Z");
 const records=dates.map((date,i)=>({date,spx_pct_above_50d:40+i*2,spx_pct_above_100d:42+i,spx_pct_above_200d:50+i,ndx_pct_above_50d:30+i,ndx_pct_above_200d:31+i,r2k_pct_above_50d:20+i,r2k_pct_above_200d:25+i}));
 const series=parseBreadthDailyDataset({data:records},now);
 assert.equal(series.length,7);
 const x=calculateBreadthRow("S5FI","50D",series.find(s=>s.symbol==="S5FI"),now);
 assert.equal(x.last,50);assert.equal(x.change,2);assert.equal(x.change3d,6);assert.equal(x.change5d,10);
 assert.equal(parseBreadthDailyDataset({data:records},new Date("2026-12-01")).length,0);
 const gap=parseBreadthDailyDataset({data:records.map((r,i)=>i===3?{...r,ndx_pct_above_50d:null}:r)},now);
 const n=calculateBreadthRow("NDFI","50D",gap.find(s=>s.symbol==="NDFI"),now);
 assert.equal(n.change,1);assert.equal(n.change3d,null);assert.equal(n.change5d,null);
 const reader=readFileSync(new URL("../lib/bluebelly-breadth-reader.ts",import.meta.url),"utf8");
 assert.match(reader,/auth\.getUser/);assert.match(reader,/app_access_allowlist/);assert.match(reader,/researchAllowed\?readResearchBreadthForSession\(session\)/);
});

test("shared breadth cache is session-keyed and research authorization remains outside the cache",()=>{
 const reader=readFileSync(new URL("../lib/bluebelly-breadth-reader.ts",import.meta.url),"utf8");
 assert.match(reader,/const session=expectedHomeEtfSession\(now\)/);
 assert.match(reader,/readPublicBreadthForSession\(session\)/);
 assert.match(reader,/readResearchBreadthForSession\(session\)/);
 assert.match(reader,/researchAllowed=includeResearchHistory&&await authorizedResearchHistory\(\)/);
 assert.match(reader,/cache:"no-store"/);
 assert.match(reader,/bluebelly_shared_breadth_session_health/);
});

test("breadth momentum requires actual sessions across Thanksgiving and rejects gaps",()=>{
 const now=new Date("2026-11-29T00:00:00Z");
 const dates=["2026-11-19","2026-11-20","2026-11-23","2026-11-24","2026-11-25","2026-11-27"];
 const source={symbol:"S5FI",sourceName:"fixture",sourceUrl:"https://example.com",points:dates.map((date,i)=>({date,value:50+i}))};
 const row=calculateBreadthRow("S5FI","50D",source,now);
 assert.deepEqual([row.last,row.change,row.change3d,row.change5d],[55,1,3,5]);
 const gap=calculateBreadthRow("S5FI","50D",{...source,points:source.points.filter(p=>p.date!=="2026-11-25")},now);
 assert.deepEqual([gap.last,gap.change,gap.change3d,gap.change5d],[55,null,null,null]);
 const lag=calculateBreadthRow("S5FI","50D",{...source,points:source.points.slice(0,-1),reportedChange5d:4},now);
 assert.equal(lag.asOf,"2026-11-25");
 assert.equal(lag.dataStatus,"UNAVAILABLE_OR_STALE");
 assert.equal(lag.change5d,null);
 const future=calculateBreadthRow("S5FI","50D",{...source,points:[...source.points,{date:"2026-11-30",value:99}]},now);
 assert.equal(future.asOf,"2026-11-27");
});

test("public heatmap fallback is rounded, source-specific, session-valid and homepage-only",()=>{
 const now=new Date("2026-11-29T17:00:00Z"),date="2026-11-27";
 const days=["13","16","17","18","19","20","23","24","25","27"];
 const values=[71,65,58,56,49,43,52,55,59,63];
 const row=(name:string,vs:number[])=>"<tr><th>"+name+"</th>"+days.map((d,i)=>'<td><div title="2026-11-'+d+': '+vs[i]+'%">'+vs[i]+'%</div></td>').join("")+"</tr>";
 const heat='<table aria-label="Share of stocks above the 50-day moving average for each of the last 10 sessions in five stock universes">'+row("All US Stocks",values.map(()=>20))+row("S&amp;P 500 Members",values)+"</table>";
 const html='<p>Updated daily after close · as of 2026-11-27</p><table><tr><th>% above their</th><th>All US Stocks</th><th>S&amp;P 500 Members</th><th>Nasdaq-100 Members</th></tr><tr><td>50-Day average · Swing</td><td>38.1%</td><td>63.3%</td><td>46.0%</td></tr><tr><td>200-Day average · Regime</td><td>35.1%</td><td>59.6%</td><td>48.5%</td></tr></table>'+heat;
 const source=parseCurrentBreadthTable(html,now)?.find(r=>r.symbol==="S5FI");
 assert.equal(source?.publicHeatmapChange5d,14);
 assert.equal(calculateBreadthRow("S5FI","50D",source,now).change5d,null);
 const home=calculateHomeBreadthRow(source,now);
 assert.equal(home.last,63.3);assert.equal(home.change5d,14);
 const partial={...source!,sourceUrl:"https://www.investing.com/indices/example",sourceName:"different index",publicHeatmapChange5d:undefined,points:[{date:"2026-11-25",value:58},{date,value:64.1}]};
 const recovered=calculateHomeBreadthRow(partial,now,source);
 assert.equal(recovered.last,63.3);assert.equal(recovered.change5d,14);assert.equal(recovered.sourceUrl,source!.sourceUrl);
 assert.equal(calculateHomeBreadthRow({...partial,publicHeatmapChange5d:14},now).change5d,null);
 assert.match(home.sourceName,/approximate 5D/);
 assert.equal(calculateHomeBreadthRow({...source!,reportedChange5d:14.17},now).change5d,14.17);
 assert.equal(parsePublicSp500Heatmap5d(heat,date,64.3,now),null);
 assert.equal(parsePublicSp500Heatmap5d(heat.replaceAll("2026-11-25:","2026-11-26:"),date,63.3,now),null);
 assert.equal(parsePublicSp500Heatmap5d(heat.replace("S&amp;P 500 Members","Other stocks"),date,63.3,now),null);
 assert.equal(parsePublicSp500Heatmap5d(heat,date,63.3,new Date("2026-12-01T12:00:00Z")),null);
});
