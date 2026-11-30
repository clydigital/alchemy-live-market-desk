import styles from "./RegimeEconomicDrivers.module.css";

type Driver={id:string;title:string;question:string;support:string;counter:string;test:string;routes:string[]};
const DRIVERS:readonly Driver[]=[
 {id:"advanced-memory",title:"Advanced memory",question:"Relative scarcity?",support:"Higher-end DRAM and HBM demand may hold up even if lower-end memory prices weaken.",counter:"New supply, customer inventory digestion or weaker funded orders could remove scarcity.",test:"HBM/DDR5 contract ASP, bit shipments, inventory and customer commitments.",routes:["ai","china","industry"]},
 {id:"storage",title:"NAND and legacy memory",question:"Selective oversupply?",support:"Storage and older DRAM have different supply and end-demand cycles from HBM.",counter:"Supply discipline and renewed enterprise SSD demand could support prices.",test:"Product-specific spot versus contract ASP, bit output, inventory and realised margin. HDD is a separate exposure.",routes:["ai","china","industry"]},
 {id:"capex",title:"AI investment impulse",question:"Growth deceleration?",support:"Installed capacity may keep increasing even after the rate of spending growth slows.",counter:"Funded projects and stronger paid demand could absorb additional capacity.",test:"Annual cash capex versus installed capacity; financed orders, cancellations and conversion. Separate forecasts from actuals.",routes:["ai","industry"]},
 {id:"hosting",title:"Compute hosting",question:"Monetisation pressure?",support:"Compute revenues need to cover power, depreciation, interest and refinancing.",counter:"High paid utilisation and long-term enforceable contracts may protect cash flows.",test:"Realised rental rates, paid utilisation, collections, contract tenor, FCF and maturities.",routes:["ai","bonds","industry"]},
 {id:"applications",title:"AI applications",question:"Downstream opportunity?",support:"Cheaper compute could improve unit economics for paying applications.",counter:"Price competition or low willingness to pay may absorb the benefit.",test:"Paid conversion, retention, marginal inference expense and incremental gross profit.",routes:["ai","china","industry"]},
 {id:"infrastructure",title:"Physical infrastructure",question:"Funded-demand test?",support:"Power, cooling and water bottlenecks are different from chip supply.",counter:"Projects can be postponed or cancelled if financing or demand fails.",test:"Requested, approved, financed and energised MW; backlog cash conversion and non-AI demand.",routes:["ai","energy","industry"]},
 {id:"equities",title:"Equity recovery",question:"Relief rally or durable recovery?",support:"A price rebound can coexist with narrow positioning or weaker earnings.",counter:"Broadening participation and stabilising revisions could confirm recovery.",test:"Matched RSP/SPY, IWM/SPY, IGV/SMH, IWF/IWD, breadth and volume. Flows need their own dated source.",routes:["breadth","compare","recession"]},
 {id:"credit",title:"Credit transmission",question:"Localised or systemic?",support:"Issuer financing stress could spread through lending and balance sheets.",counter:"Absorption of new issuance and stable broad credit may contain it.",test:"HY/IG/CCC OAS, KRE/BKLN/HYG prices, lending standards, claims and real consumption. ETF prices are not spreads.",routes:["bonds","breadth","recession","compare","housing"]},
 {id:"oil",title:"Oil supply and demand",question:"Shortage to surplus?",support:"Restored physical flows or higher output could relieve supply pressure.",counter:"Disruptions, refinery constraints or strong demand could sustain tightness.",test:"Actual transit, inventories, physical differentials, refined-product cracks and demand; distinguish forecasts.",routes:["energy","fed"]},
 {id:"rates",title:"Policy and inflation",question:"Persistent restriction?",support:"Cheaper oil does not necessarily resolve core inflation.",counter:"Cooling core prices and labour demand may ease policy pressure.",test:"Core inflation, labour, front-end rates and real yields; distinguish growth shock from disinflation.",routes:["fed","bonds","recession","gold","yen","compare"]},
];
export default function RegimeEconomicDrivers({scope="all"}:{scope?:string}){
 const rows=scope==="all"?DRIVERS:DRIVERS.filter(r=>r.routes.includes(scope));
 if(!rows.length)return null;
 return <section className={styles.panel} data-regime-economic-drivers="2026-11-30-research-questions" aria-label="Economic drivers and research tests">
  <p className={styles.kicker}>RESEARCH PRIORITIES · 30 NOVEMBER 2026</p>
  <h2>{scope==="all"?"AI differentiation and cross-market transmission":"What would change the assessment?"}</h2>
  <p className={styles.intro}>Separate investment, operating economics and paid demand. These are conditional research questions, not newly verified observations, public regime verdicts or trade signals. The live evidence and its original dates remain authoritative.</p>
  <div className={styles.grid}>{rows.map(r=><article key={r.id} className={styles.card}>
   <span className={styles.label}>{r.title}</span><h3>{r.question}</h3><p>{r.test}</p>
   <details><summary>Mechanism and countercase</summary><p><strong>Why it matters:</strong> {r.support}</p><p><strong>What would challenge it:</strong> {r.counter}</p></details>
  </article>)}</div>
 </section>;
}
