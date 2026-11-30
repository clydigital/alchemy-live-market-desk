import RegimeEconomicDrivers from "@/components/blue-desk/RegimeEconomicDrivers";
import InstitutionalRiskMonitor from "@/components/blue-desk/InstitutionalRiskMonitor";
import {loadVolatilityAnchors} from "@/lib/market-monitor";
import {buildInstitutionalRisk} from "@/lib/bluebelly-institutional-risk";
import {buildFedRateWatch,nextFomcDecision} from "@/lib/bluebelly-next-rate-decision";
import {getEconomicCalendar} from "@/lib/calendar";
import {buildPresenterCalendar} from "@/lib/presenter-calendar";
import {buildDivergenceRadar} from "@/lib/bluebelly-divergence-radar";
import {getEarningsCase} from "@/lib/bluebelly-earnings-investor-stories";
import Link from "next/link";
import { redirect } from "next/navigation";
import PublishedResearchDispatches from "@/components/blue-desk/PublishedResearchDispatches";
import MarketTakeaway from "@/components/blue-desk/MarketTakeaway";
import {getPublishedMacroPulseBriefs} from "@/lib/blue-desk-macropulse-brief-server";
import {projectPublishedResearchFocus,researchForPublicLens} from "@/lib/blue-desk-published-research-focus";
import { headers } from "next/headers";
import type { CSSProperties } from "react";
import PublicTreasuryLadder from "@/components/blue-desk/PublicTreasuryLadder";
import RatesPolicyMonitor from "@/components/blue-desk/RatesPolicyMonitor";
import {fetchJapanMofJgbYields} from "@/lib/providers/japan-mof-jgb-yields";
import {fetchBundesbankBund10} from "@/lib/providers/bundesbank-bund10";
import {fetchBoeGilt10} from "@/lib/providers/boe-gilt10";

import BlueDeskHeader from "@/components/blue-desk/BlueDeskHeader";
import MarketMoversOverview from "@/components/blue-desk/MarketMoversOverview";
import {buildScannerDiscovery} from "@/lib/bluebelly-scanner-discovery";
import XlBenchmarkSynergyPanel from "@/components/blue-desk/XlBenchmarkSynergy";
import {buildXlBenchmarkSynergy} from "@/lib/bluebelly-xl-benchmark-synergy";
import PublicMarketScreener from "@/components/blue-desk/PublicMarketScreener";
import MarketFundamentalComparison from "@/components/blue-desk/MarketFundamentalComparison";
import {projectPublicEquityCoverage} from "@/lib/bluebelly-equity-coverage";
import {readPublicFundamentalComparison} from "@/lib/bluebelly-fundamental-comparison-server";
import MarketDivergenceWatch from "@/components/blue-desk/MarketDivergenceWatch";
import {buildMarketDivergenceWatch} from "@/lib/bluebelly-market-divergence-watch";
import {buildMarketCompassSummary} from "@/lib/bluebelly-market-compass";
import PublicAssetCatalogue from "@/components/blue-desk/PublicAssetCatalogue";
import {searchPublicAssetCatalogue} from "@/lib/bluebelly-public-asset-catalogue";
import SectorDivergenceFeature from "@/components/blue-desk/SectorDivergenceFeature";
import JobsLabourFeature from "@/components/blue-desk/JobsLabourFeature";
import { readPublicUsJobs } from "@/lib/bluebelly-us-jobs-reader";
import { MarketIcon, type MarketIconName } from "@/components/blue-desk/MarketIcon";
import {
  PUBLIC_MARKET_GROUPS, publicMarketGroup, publicMarketObservations, publicGovernmentRateTrends, publicSectorSessionObservations,
} from "@/lib/blue-desk-public-markets";
import { blueDeskPublicHref } from "@/lib/blue-desk-host";
import {expectedHomeEtfSession} from "@/lib/bluebelly-home-etf-history";
import { getMarketMonitor } from "@/lib/market-monitor-public";
import {getSourceDatedBreadth} from "@/lib/bluebelly-breadth-reader";
import {currentReviewedPublicFocus} from "@/lib/bluebelly-reviewed-public-focus";
import {calculateBreadthRow,marketParticipationResearch} from "@/lib/bluebelly-breadth-dated";
import styles from "../blue-desk.module.css";
import legibility from "./legibility.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Markets | Blue Desk",
  description: "Source-dated observations across stocks, rates, energy, currencies and credit.",
};

type Props = {
  searchParams: Promise<{ group?: string | string[]; view?: string | string[]; ticker?: string | string[]; mode?: string | string[]; window?: string | string[]; "catalogue-q"?: string | string[]; "catalogue-scope"?: string | string[]; "catalogue-page"?: string | string[] }>;
};

const GROUP_ICONS: Record<string, MarketIconName> = {
  all: "global", ai: "chip", breadth: "equities", rates: "rates", energy: "oil",
  fx: "currency", credit: "credit", equities: "equities", metals: "gold",
};

const BREADTH_WATCHES = [
  {symbol:"S5TW",label:"S&P 500 · above 20D",family:"S&P 500"},
  {symbol:"S5FI",label:"S&P 500 · above 50D",family:"S&P 500"},
  {symbol:"S5OH",label:"S&P 500 · above 100D",family:"S&P 500"},
  {symbol:"S5TH",label:"S&P 500 · above 200D",family:"S&P 500"},
  {symbol:"NDFI",label:"Nasdaq 100 · above 50D",family:"Nasdaq 100"},
  {symbol:"NDTH",label:"Nasdaq 100 · above 200D",family:"Nasdaq 100"},
  {symbol:"R2FI",label:"Russell 2000 · above 50D",family:"Russell 2000"},
  {symbol:"R2TH",label:"Russell 2000 · above 200D",family:"Russell 2000"},
] as const;

export default async function BlueDeskMarketsPage({ searchParams }: Props) {
  const query = await searchParams;
  const now = new Date();
  const mode: "assets" | "compare" | "watch" | "risk" =
    query.mode==="compare"?"compare":query.mode==="watch"?"watch":query.mode==="risk"?"risk":"assets";
  const watchWindow: "1D" | "3D" | "5D" =
    query.window==="3D"?"3D":query.window==="5D"?"5D":"1D";
  // Existing group deep links retain their original table/filter semantics.
  const group = mode==="assets"?publicMarketGroup(query.group):"all";
  const host = (await headers()).get("host");
  // Keep the public route allowlist unchanged: a bounded query selects only
  // one of seven dated editorial cases, never arbitrary owner records.
  const readTicker=typeof query.ticker==="string"?query.ticker:"";
  const detail=query.view==="earnings"?getEarningsCase(readTicker):null;
  if(detail)redirect(blueDeskPublicHref("/blue-desk/earnings",host)+"?view=earnings&ticker="+encodeURIComponent(detail.ticker));
  // The unfiltered Markets entry opens discovery; legacy filtered URLs remain native.
  if(query.mode==="screener" || Object.keys(query).length===0)
    redirect(blueDeskPublicHref("/blue-desk/markets/scanner",host));
  const [monitor,breadthHistory,researchDigests,usJobs,japan,bund,gilt,riskVolatility,riskMacro] = await Promise.all([
    getMarketMonitor().catch(() => null),
    getSourceDatedBreadth(mode==="compare"||mode==="watch"||group==="breadth").catch(()=>({series:[],retrievalStatus:"fallback" as const,researchHistory:false})),
    mode!=="risk"?getPublishedMacroPulseBriefs(6).catch(()=>[]):Promise.resolve([]),
    mode==="assets"&&group==="all"?readPublicUsJobs():Promise.resolve(null),
    // International providers only run when the reader deliberately opens
    // the Rates category. Never add three remote requests to every market view.
    mode==="assets"&&group==="rates"?fetchJapanMofJgbYields().catch(()=>null):Promise.resolve(null),
    mode==="assets"&&group==="rates"?fetchBundesbankBund10().catch(()=>null):Promise.resolve(null),
    mode==="assets"&&group==="rates"?fetchBoeGilt10().catch(()=>null):Promise.resolve(null),
    // The full risk reader moved from Home. Reuse the existing cached sources.
    mode==="risk"?loadVolatilityAnchors().catch(()=>[]):Promise.resolve([]),
    mode==="risk"?getEconomicCalendar().catch(()=>[]):Promise.resolve([]),
  ]);
  // Public markets are independent of private investment portfolios.
  const monitoredRows=publicMarketObservations(monitor?.rows || [],group);
  const marketContext=mode==="assets"&&group==="all"?
    buildMarketCompassSummary(buildMarketDivergenceWatch(monitoredRows,"1D"),now):null;
  const breadthObservations = group==="breadth"
    ? BREADTH_WATCHES.map(item=>calculateBreadthRow(
        item.symbol,item.label,breadthHistory.series.find(row=>row.symbol===item.symbol)))
    : [];
  const observations=[...monitoredRows,...breadthObservations];
  const fundamentals=mode==="assets"&&group==="equities"?await readPublicFundamentalComparison(projectPublicEquityCoverage(monitor?.rows??[],now).rows,now):null;
  const xlSynergy=mode==="compare"?buildXlBenchmarkSynergy(monitor?.rows??[],now):null;
  const divergenceRadar=mode==="watch"?buildDivergenceRadar([...(monitor?.rows??[]),...(monitor?.divergenceRows??[])],breadthHistory.series,now):null;
  const movers=mode==="assets"&&group==="all"?buildScannerDiscovery(monitoredRows,now,publicSectorSessionObservations(monitor?.rows??[],expectedHomeEtfSession(now)),expectedHomeEtfSession(now),monitor?.sectorProviderFailures??(monitor?[]:["XLB","XLC","XLE","XLF","XLI","XLK","XLP","XLRE","XLU","XLV","XLY"])):null;
  const catalogue=mode==="assets"&&group==="all"?
    searchPublicAssetCatalogue(publicMarketObservations(monitor?.rows||[],"all"),{
      query:query["catalogue-q"],scope:query["catalogue-scope"],page:query["catalogue-page"],
    }):null;
  const participation=marketParticipationResearch([
    ...publicMarketObservations(monitor?.rows||[],"all"),
    ...BREADTH_WATCHES.map(item=>calculateBreadthRow(
      item.symbol,item.label,breadthHistory.series.find(row=>row.symbol===item.symbol))),
  ]);
  const breadthPrimary=["S5FI","S5TH","NDFI","NDTH","R2FI","R2TH","S5OH"].map(symbol=>
    BREADTH_WATCHES.find(row=>row.symbol===symbol)!
  ).map(item=>({item,reading:calculateBreadthRow(item.symbol,item.label,
    breadthHistory.series.find(row=>row.symbol===item.symbol))}));
  const breadthValue=(n:number|null,unit:"%"|"pp")=>
    n===null?"—":`${n>0&&unit==="pp"?"+":""}${n.toFixed(2)}${unit==="pp"?" pp":"%"}`;

  const selected = PUBLIC_MARKET_GROUPS.find(item => item.id === group)!;
  const reviewedFocus=(group==="all"||group==="energy")?currentReviewedPublicFocus(now):[];
  const lens=group==="all"?"all":group==="energy"?"energy":group==="rates"?"rates":group==="ai"?"ai":null;
  const editorialResearch=lens?researchForPublicLens(projectPublishedResearchFocus(researchDigests,now,6),lens):[];

  return (
    <main className={`${styles.page} ${legibility.publicMarketsLegibility} ${legibility.compactMarkets}`} data-blue-desk-markets="public-observations">
      <BlueDeskHeader activePath="/blue-desk/markets" />
      
        <div className={styles.content}>
        <header className={`${styles.calendarHero} ${legibility.marketHero}`}>
          <div>
            <p className={styles.kicker}>CROSS-ASSET OBSERVATIONS</p>
            <h1><MarketIcon name="market" size={33} /> Markets</h1>
            <p className={styles.heroDeck}>
              Search assets, compare performance, inspect divergences or review market risk.
            </p>
            <p><Link href={blueDeskPublicHref("/blue-desk/markets/scanner",host)}>Open Scanner →</Link></p>
          </div>
          <div className={styles.calendarClock}>
            <span className={styles.kicker}>ACTIVELY MONITORED</span>
            <strong className={styles.publicMarketTotal}>
              {monitor ? `${monitor.rows.length} instruments` : "Temporarily unavailable"}
            </strong>
            <small>Source dates appear alongside prices</small>
          </div>
        </header>        {marketContext?<aside className={legibility.marketContextStrip}
          data-markets-whiteboard="market-compass-context" aria-label="Current source-dated market reading">
          <div><small>MARKET WHITEBOARD / 1D EQUITY SESSION</small>
           <strong>{marketContext.title}</strong>
           <p>{marketContext.contradiction}</p>
           <span>{marketContext.sourceSession?"Matched "+marketContext.sourceSession:"No verified matched session"} · Not a fundamental regime or event cause</span>
          </div>
          <Link href={blueDeskPublicHref("/blue-desk/regime-watch",host)}>Explain &amp; test the reading ↗</Link>
         </aside>:null}


        <nav aria-label="Markets working modes" data-markets-working-modes="five"
          className={legibility.workingModes}>
          <Link href={blueDeskPublicHref("/blue-desk/markets/scanner",host)}>Screener</Link>
          <Link href={blueDeskPublicHref("/blue-desk/markets?mode=assets",host)}
            aria-current={mode==="assets"?"page":undefined}>All Assets</Link>
          <Link href={blueDeskPublicHref("/blue-desk/markets?mode=compare",host)}
            aria-current={mode==="compare"?"page":undefined}>Compare</Link>
          <Link href={blueDeskPublicHref("/blue-desk/markets?mode=watch",host)}
            aria-current={mode==="watch"?"page":undefined}>Divergence Watch</Link>
          <Link href={blueDeskPublicHref("/blue-desk/markets?mode=risk",host)}
            aria-current={mode==="risk"?"page":undefined}>Risk &amp; Positioning</Link>
        </nav>
        {mode==="compare"?<nav aria-label="Markets page sections"
          className={legibility.focusNavigation} data-markets-primary="breadth-and-comparison">
          <a href="#market-group-heading">ETF comparisons</a>
          <a href="#xl-benchmark-synergy">XLs vs indices</a>
          <a href="#breadth-watch-heading">Market breadth</a>
        </nav>:mode==="assets"?<nav aria-label="Markets page sections"
          className={legibility.focusNavigation} data-markets-primary="asset-catalogue">
          <a href="#market-group-heading">All instruments</a>
          <Link href={blueDeskPublicHref("/blue-desk/markets?group=equities",host)+"#market-fundamentals"}>Fundamentals</Link>
          {movers?<a href="#market-movers">Top movers</a>:null}
          {movers?<a href="#xl-sector-pulse">XL sectors</a>:null}
          {group==="all"?<a href="#yield-ladder">US yields</a>:null}
          {group==="rates"?<a href="#rates-policy-heading">Yields &amp; FedWatch</a>:null}
          {group==="all"?<a href="#jobs-monitor">US jobs</a>:null}
        </nav>:null}
        {mode==="assets"?<details open className={legibility.categoryDisclosure}>
          <summary>Browse assets by category</summary>
          <nav aria-label="Market group" className={`${styles.publicMarketGroups} ${legibility.marketGroups}`}>
            {PUBLIC_MARKET_GROUPS.map(item=><Link key={item.id}
              href={blueDeskPublicHref("/blue-desk/markets?group="+item.id,host)}
              className={group===item.id?styles.calendarTabActive:styles.calendarTab}
              aria-current={group===item.id?"page":undefined}>
              <MarketIcon name={GROUP_ICONS[item.id]||"market"} size={17}/>
              {item.label}
            </Link>)}
          </nav>
        </details>:null}
        {movers?<MarketMoversOverview data={movers}
          compareHref={blueDeskPublicHref("/blue-desk/markets?mode=compare",host)+"#market-group-heading"}
          watchHref={blueDeskPublicHref("/blue-desk/markets?mode=watch",host)}
          scannerHref={blueDeskPublicHref("/blue-desk/markets/scanner",host)}/>:null}
        {mode==="risk"?<section aria-label="Risk and positioning" data-markets-risk="source-dated">
          <InstitutionalRiskMonitor
            rows={buildInstitutionalRisk(riskVolatility,monitor?.rows??[],now)}
            equityTape={buildMarketCompassSummary(buildMarketDivergenceWatch(publicMarketObservations(monitor?.rows||[],"all"),"1D"),now)}
            rates={buildFedRateWatch(monitor?.rows??[],now)}
            nextDecision={nextFomcDecision(buildPresenterCalendar(riskMacro,{events:[],coverage:"unavailable",warning:"Earnings not required for policy watch"},now).events,now)}/>
          <aside className={styles.secondaryPanel}>
            <h2>Positioning and confirmation</h2>
            <p>Risk estimates describe potential loss magnitude; positioning extremes and breadth may support a conditional reversal setup, not a forecast on their own.</p>
            <p><Link href={blueDeskPublicHref("/blue-desk/qqq-positioning",host)}>QQQ positioning →</Link>{" · "}<Link href={blueDeskPublicHref("/blue-desk/markets?mode=compare",host)+"#breadth-watch-heading"}>Market breadth →</Link>{" · "}<Link href={blueDeskPublicHref("/blue-desk/regime-watch",host)}>Regime hypotheses and next tests →</Link></p>
          </aside>
        </section>:null}
        {mode==="watch"?<section aria-labelledby="divergence-watch-heading" className={`${styles.section} ${legibility.marketSection}`}>
          <p className={styles.kicker}>01 / WHAT IS NOT MOVING TOGETHER?</p>
          <h2 id="divergence-watch-heading">Divergence Watch</h2>
          <MarketDivergenceWatch observations={publicMarketObservations(monitor?.rows||[],"all")} radar={divergenceRadar}
            window={watchWindow}
            windowHrefs={{
              "1D":blueDeskPublicHref("/blue-desk/markets?mode=watch&window=1D",host)+"#divergence-watch",
              "3D":blueDeskPublicHref("/blue-desk/markets?mode=watch&window=3D",host)+"#divergence-watch",
              "5D":blueDeskPublicHref("/blue-desk/markets?mode=watch&window=5D",host)+"#divergence-watch",
            }}/>
        </section>:null}

        {mode==="compare"?<RegimeEconomicDrivers scope="compare"/>:null}
 {mode==="compare"?<section className={`${styles.section} ${legibility.marketSection}`}
          aria-labelledby="breadth-watch-heading" data-market-breadth-watch="research-first">
          <div className={styles.sectionHead}><div>
            <p className={styles.kicker}>01 / THE HEALTH OF THE RALLY</p>
            <h2 id="breadth-watch-heading">Market breadth</h2>
            <p>Are more stocks joining the move, or is the index being carried by a few leaders?</p>
          </div></div>
          <div className={legibility.breadthPrimary}>
            {breadthPrimary.map(({item,reading})=><article key={item.symbol}
              className={legibility.breadthStat}>
              <div className={legibility.breadthStatHeading}>
                <strong>{item.symbol}</strong><span>{item.label}</span>
              </div>
              <div className={legibility.breadthValueRow}>
                {reading.dataStatus==="SOURCE_DATED_SECONDARY" && reading.last!==null
                  && Number.isFinite(reading.last) && reading.last>=0 && reading.last<=100
                  ? <span className={legibility.breadthDial} aria-hidden="true"
                      style={{"--breadth-fill":`${reading.last}%`} as CSSProperties}/>
                  : <span className={legibility.breadthDialUnavailable} aria-hidden="true"/>}
                <div><strong className={legibility.breadthLevel}>{breadthValue(reading.last,"%")}</strong>
                <p>{item.label}</p></div>
              </div>
              <div className={legibility.breadthChanges}>
                {([{name:"1D",value:reading.change},{name:"3D",value:reading.change3d},
                  {name:"5D",value:reading.change5d}] as const).map(period=><div key={period.name}>
                  <small>{period.name}</small>
                  <strong data-direction={period.value===null?"unknown":period.value>0?"up":period.value<0?"down":"flat"}>
                    {breadthValue(period.value,"pp")}</strong>
                </div>)}
              </div>
              <small className={legibility.breadthSourceLine}>Source session {reading.asOf||"unavailable"} · {reading.dataStatus==="SOURCE_DATED_SECONDARY"?
               "Secondary daily observation":"Stale or unverified"}</small>
              <small className={legibility.breadthSourceLine}>{reading.sourceName} · <a href={reading.sourceUrl??"https://www.thetrading.tools/stocks-above-moving-average"} target="_blank" rel="noreferrer">Source ↗</a></small>
            </article>)}
          </div>
          <p className={styles.subtle}>Breadth is the percentage of members above their moving averages. Current-member and Russell 2000-style proxies are labelled separately from historical index levels. 1D/3D/5D changes require verified observations from the same series; unavailable changes remain blank. {!breadthHistory.researchHistory?"Sign in to the allowlisted research workspace for the full daily proxy history.":""}</p>
          <details className={legibility.breadthDiagnostic}>
            <summary><strong>{participation.headline}</strong><span>Research mechanism and next tests</span></summary>
            <div className={styles.secondaryPanel} data-breadth-research-diagnostic={participation.status}>
              <h3>{participation.headline}</h3>
              <MarketTakeaway why={participation.interpretation} nextTest={participation.nextTest} compact/>
              <p><strong>What to check next:</strong> {participation.nextTest}</p>
              <small>Through {participation.asOf||"an unavailable source date"} ·
                Source refresh: {breadthHistory.retrievalStatus}.
                Research context, not an automatic Regime/Dossier update or trade signal.</small>
            </div>
          </details>
          <details className={legibility.breadthMore}>
            <summary>Other breadth series</summary>
            <p>These series remain source links until independently dated readings are verified.</p>
            <div className={legibility.breadthGrid}>
              {BREADTH_WATCHES.filter(item=>!breadthPrimary.some(p=>p.item.symbol===item.symbol))
                .map(item=><a key={item.symbol}
                 href={`https://www.tradingview.com/chart/?symbol=INDEX%3A${item.symbol}`}
                 target="_blank" rel="noreferrer" className={legibility.breadthLink}>
                  <strong>{item.symbol}</strong><span>{item.label}</span>
                  <small>Inspect external chart ↗</small>
                </a>)}
            </div>
          </details>
        </section>:null}

        {catalogue?<PublicAssetCatalogue data={catalogue}
          baseHref={blueDeskPublicHref("/blue-desk/markets",host)}/>:null}

        {(mode==="assets"||mode==="compare")?<section aria-labelledby="market-group-heading" className={`${styles.section} ${legibility.marketSection}`}>
          <div className={styles.sectionHead}>
            <div>
              <p className={styles.kicker}>{mode==="assets"?"01 / AVAILABLE SOURCE-DATED ASSETS":"02 / RELATIVE MARKET LEADERSHIP"}</p>
              <h2 id="market-group-heading"><MarketIcon name={GROUP_ICONS[group]} size={24} /> {mode==="assets"?(group==="all"?"Instrument screener":selected.label):"ETF & sector comparisons"}</h2>
              <p>{mode==="assets"?"Search, filter and sort 1D, 3D and 5D observations. Missing prices and history remain unavailable.":"Compare matched-session ETF performance and sector leadership."}</p>
            </div>
          </div>


          {xlSynergy?<XlBenchmarkSynergyPanel data={xlSynergy}/>:null}
          <PublicMarketScreener key={group} observations={observations} group={group} dataAvailable={Boolean(monitor)} mode={mode==="compare"?"compare":"assets"} />
        </section>:null}

        {fundamentals?<><MarketFundamentalComparison rows={fundamentals.rows} status={fundamentals.status}/><aside className={styles.secondaryPanel}><Link href="https://bluebelly-desk.vercel.app/market-tools#ema-sd-levels">Daily / weekly / monthly EMA-SD levels · owner research →</Link><p>Technical levels supplement fundamentals; private provider access and validation required.</p></aside></>:null}
        {mode==="assets"&&group==="all"?
          <PublicTreasuryLadder rows={publicMarketObservations(monitor?.rows||[],"rates")}/>:null}
        {mode==="assets"&&group==="rates"?
          <RatesPolicyMonitor observations={publicMarketObservations(monitor?.rows||[],"rates")}
            trends={publicGovernmentRateTrends(monitor?.rows||[])}
            sovereigns={[
              {country:"Germany",tenor:"10Y",yieldPct:bund?.status==="OK"||bund?.status==="PARTIAL"?bund.latest?.yieldPct??null:null,asOf:bund?.latest?.date??null,change5dBp:bund?.status==="OK"?bund.change5dBp:null,sourceUrl:bund?.sourceUrl??null,status:bund?.status??"UNAVAILABLE"},
              {country:"United Kingdom",tenor:"10Y",yieldPct:gilt?.status==="OK"||gilt?.status==="PARTIAL"?gilt.latest?.yieldPct??null:null,asOf:gilt?.latest?.date??null,change5dBp:gilt?.status==="OK"?gilt.change5dBp:null,sourceUrl:gilt?.sourceUrl??null,status:gilt?.status??"UNAVAILABLE"},
              ...(["2Y","10Y","30Y"] as const).map(tenor=>({country:"Japan",tenor,yieldPct:japan?.status==="OK"||japan?.status==="PARTIAL"?japan.latest?.[tenor==="2Y"?"y2":tenor==="10Y"?"y10":"y30"]??null:null,asOf:japan?.asOf??null,change5dBp:japan?.status==="OK"?japan.changes5dBp[tenor==="2Y"?"y2":tenor==="10Y"?"y10":"y30"]:null,sourceUrl:japan?.sourceUrls[0]??null,status:japan?.status??"UNAVAILABLE"})),
            ]} />:null}

        {mode==="compare"?<section className={legibility.relatedResearch} aria-label="Related market investigation">
          <h2>Supporting research and catalysts</h2>
          <p>Original-source material and unresolved investigations. These do not replace the dated market readings above.</p>
        </section>:null}
        {mode==="assets"&&group==="all"&&usJobs?<JobsLabourFeature data={usJobs}/>:null}
        {mode==="compare"&&(group==="all"||group==="equities"||group==="ai"||group==="energy")?
          <SectorDivergenceFeature mode="markets"
            articleHrefBase={blueDeskPublicHref("/blue-desk/newsroom",host)}
            crossLinkHref={blueDeskPublicHref("/blue-desk/newsroom",host)+"#sector-divergences"}/>:null}
        {mode==="compare"?<PublishedResearchDispatches items={editorialResearch} mode="market"
          readerHref={blueDeskPublicHref("/blue-desk/newsroom",host)}/>:null}
        {mode==="assets"?reviewedFocus.map(focus=><section key={focus.id} data-markets-reviewed-catalyst={focus.id}
          className={legibility.marketSection} style={{padding:"14px 18px",margin:"10px 0"}}>
          <p className={styles.kicker}>REVIEWED ENERGY CATALYST · {focus.eventDay} · SOURCE DATE ONLY</p>
          <h2>{focus.headline}</h2><p>{focus.fact}</p>
          <MarketTakeaway why={focus.mechanism} nextTest={focus.test} compact/>
          <p><strong>Market test:</strong> {focus.test} This is not evidence of a verified price reaction.</p>
          <p><Link href={blueDeskPublicHref("/blue-desk/key-stories",host)+focus.href}>Read the source-reviewed story →</Link>
          {" · "}<Link href={blueDeskPublicHref("/blue-desk/hormuz",host)}>Check source-dated crossings and fuel markets →</Link></p>
        </section>):null}


        {/* Keep old fragment bookmarks useful without duplicating the earnings reader. */}
        <aside id="earnings-research" className={styles.secondaryPanel}>
          <span id="earnings-fundamentals"/><span id="coreweave-credit-watch"/>
          <Link href={blueDeskPublicHref("/blue-desk/earnings",host)}>Earnings, company fundamentals and financing research →</Link>
        </aside>

        <footer className={styles.footer}><span>Blue Desk</span></footer>
      </div>
    </main>
  );
}
