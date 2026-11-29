# Creator video extraction fidelity benchmark v1

Status: pilot only; live Gemini video test pending. Do not replace production prompt, claim transcript recovery, or add automatic paid calls until the benchmark is executed and passes. Existing GEMINI_SUMMARY_ONLY provenance, permissions, retry policy and one-call budget remain unchanged.

## Candidate prompt (one video, one structured request)

Use the existing gemini-video-analysis/1 JSON response schema. Inspect the supplied video itself from beginning to end, including audible speech and readable on-screen charts/slides. Do not research externally while extracting. A title, thumbnail or description is not video access. If access is incomplete, mark partial and state inspected/uninspected sections; if inaccessible, mark unavailable. Never invent timecodes, chart levels, quotations, sources, trades or missing portions.

Before writing, inventory each substantive segment in chronological order; ignore promotion and repeated rhetoric. Extract one atomic claim per material proposition, preserving chronology and retaining distinct assets, horizons and scenarios. Use up to 50 claims; if more are material, prioritise quantitative claims, mechanisms, actual positions, conditional triggers and countercases; explicitly list omitted topic areas in uncertainty. No minimum claim count. Answer these questions only where the video supplies an answer:

1. THESIS/CHANGE — What is the speaker's main argument? What has changed compared with an earlier view explicitly described in this video?
2. VIEW — Which exact asset, instrument, sector or company, direction, horizon and degree of conviction? Separate near-term and long-term; leave unspoken horizon unknown.
3. MECHANISM/TRANSMISSION — What premises lead to which intermediate steps and final effect? Distinguish claimed cause, correlation, example, alternative explanation and speaker speculation.
4. FIGURE/VALUATION — What number, unit, currency, sign, range, period, comparison base and metric definition? Is it reported actual, forecast, guidance, consensus, hypothetical example, speaker calculation or uncertainty? Preserve qualifiers and competing figures. Do not repair ASR ambiguities silently.
5. CHART — What exact ticker/instrument, timeframe, axis, date, indicator, level, trend, boundary or condition is actually visible/audible? Distinguish readable screen evidence from spoken interpretation. Do not guess illegible labels.
6. POSITION/SUGGESTION — What does the speaker say they actually hold, did, plan, advise or merely illustrate? Do not convert an opinion into a trade, a hypothetical portfolio into holdings, or a bullish rating into a price target.
7. TRIGGER/IF–THEN — What measurable confirmation, entry, exit, invalidation or time horizon is stated? Distinguish necessary vs sufficient conditions, AND vs OR, and absent levels.
8. COUNTERCASE/RISK — What could disprove the thesis? What opposing explanation or trade-off does the speaker acknowledge? Keep model-generated alternatives separately classified inference.
9. CATALYST/WATCH — Which event, release, timing and exact variable would change the view? Preserve named next tests and missing decision inputs.
10. SOURCE/EVIDENCE GEM — Who actually made the claim (speaker, management, analyst, chart, quoted outlet)? Identify source, metric, period and targeted external verification; give a URL only if visible/stated. Treat a quoted source as attributed, not independently verified.
11. COMPLETENESS — Review segment inventory against claims: missing figures, countercases, conditional language, secondary assets, and unintelligible or unviewed portions. Record gaps honestly; no invented data.

For each claim use the existing fields: text (prefix + atomic paraphrase + speaker/source attribution, period, unit, qualifier and condition as applicable), classification (creator_claim, observable_content, inference), timestampSeconds (directly recoverable only, else null), figures, dates, requiresVerification and specific verificationTarget. Market claims, statistics, external news and causal assertions require verification. Put any model-generated research question in inference; never present it as speaker content. Do not include extensive verbatim reconstruction. Summary and mainThesis synthesise the claims; directionalBias and conviction describe expressed overall stance, mixed/unclear when appropriate. Contradictions preserve genuine internal tension; uncertainty identifies inaccessible material and missing inputs. The result is GEMINI_SUMMARY_ONLY, not a transcript, independently verified fact, public evidence or trade instruction.

## Blind evaluation protocol

Use the exact original video ID, keep saved transcript and reference checklist out of both candidate and baseline video requests. Compare current prompt vs candidate on the same available video access, model, output schema and budget. Use at most one call per prompt per video within verified existing included quota; if unavailable, record NOT_RUN rather than substitute another model or make paid requests. Start with the short TraderNick case; escalate to the remaining two only after valid access and output. Log actual model/prompt versions, coverage, latency, result status, token/cost metadata if available, and whether access is partial. Do not test repeatedly against an unavailable provider. No new scheduler, storage schema or public publication.

Score each reference proposition once: 1 faithful, 0.5 incomplete but not misleading, 0 omitted or incorrect. Grade the six groups independently as mean of applicable propositions, then weighted sum: coverage 25; numerical fidelity 20; causal reasoning 20; positioning/triggers 15; attribution 10; counterarguments/uncertainty 10. Use N/A only for genuinely absent categories; normalise applicable weights. Record unsupported additions separately (including false timecodes, inferred holdings, fabricated quotations, wrong units or misattributed statements). Any material fabrication, mistaken actual/forecast/position or deceptive access claim is a hard failure regardless of score. Proposed gate: each valid full-access sample >=85/100, no material fabrication, candidate improves material-claim coverage without worsening numerical/attribution fidelity; otherwise revise, don't promote. Partial access may produce research leads but not a passing full-video benchmark. Store only minimal paraphrased references; no transcript copies or sensitive material.

## Reference checks (manually extracted from existing saved captions, not externally verified facts)

These are seed checklists, not exhaustive gold standards; recheck original caption segments for grading and visually verify chart-only facts independently. Video content is dated historical evidence, not current facts.

### TraderNick — X6dNUHT552E (209s)
- Coverage: tech selloff and precious-metal co-movement; gold near yearly lows; background central bank buying; momentum and macro trading approach.
- Numbers: gold approximately 35% from highs; silver approximately 67% with explicit doubt; hypothetical $1bn fund with $200m gold (not actual positions); 20–30% equity decline example, not forecast; Dec 9 expected Fed hike and possible further hikes into 2027.
- Mechanism: potential AI margin calls => cash needs => indiscriminate portfolio sales including gold; VIX spike/margin requirements may intensify liquidation; inflation and relatively stable jobs/economy support rate hikes, strong dollar also pressures metals.
- Position/trigger: remains short precious metals as hedge; trails stops; looks for break below lows to continue trailing. No stated entry/size/exact stop/target.
- Attribution: creator's potential explanation, not proven margin flows; example is hypothetical.
- Countercase: central bank purchases can coexist with selling pressure; passive stock demand analogy; uncertain extent of further decline.

### MeetKevin — fCEY_9vg6Xk (567s)
- Coverage: reported CEO/board reinstatement and governance changes; potential recruitment difficulty; bullish market/Nvidia view.
- Numbers: approximately 14% Friday stock decline; $130bn revenue guidance +/-3% (speaker compares to +/-2%); approximately 30% stock rise at time of video; self-described bull/bear scale 7–9. All historical speaker-reported, not current prices.
- Mechanism: speaker links share-price decline and perceived lack of alternative leadership to reinstatement; circular-funding selectivity and prior earnings/guidance tied to leadership; comparison to OpenAI leadership reinstatement.
- Position/trigger: describes buying market/opportunity despite rally; no exact order, position size, price target or stop stated.
- Attribution: quoted issuer announcement (verify original) versus creator's conjecture about board motives, government involvement, alternate CEO candidates and investigation; distinguish reported public comments from speculative direct intervention. Avoid reproducing irrelevant personal speculation.
- Countercase/uncertainty: investigation not established resolved; potential governance risk; speaker's explanations for selection process are hypotheses, not confirmed.

### Wall Street Truthbombs — s4sZdOCsJGw (735s)
- Coverage: memory-cost shock affects Intel unit demand vs Apple's price pass-through and margin; customer/shareholder split; supply limits and earnings catalyst.
- Numbers: Intel -29.3% Friday, >45% October; Intel PC unit outlook -12% this year/-10% 2027; Nasdaq -2.9%, Nvidia -4.2%, Apple -1.2%; Apple $5.03tn vs Nvidia $4.93tn; Apple near $351.73 record (2% below); MacBook Air $1099 to $1299 (~18%); iPad Air $599 to $749 (~25%); Mac mini entry $599 to $799 via model removal; gross margin 50.1% prior, guidance 47–48% including ~1pp tariff refund, underlying 46–47% per creator; $113.4bn expected revenue => roughly $1.1bn per margin point (gross profit approximation, not EPS/net income); last-quarter revenue +16%, iPhone +22%, EPS $2.02/+29%; guidance revenue +9–11%, iPhone mid-teens; ~37x forward earnings and ~3.5% implied move from preview, ~ $175bn illustrative market-cap move; three DRAM suppliers attributed to management.
- Mechanism: AI datacentre memory demand => component price increase => Intel PC affordability/fixed IT budgets reduce units; Apple ecosystem switching costs support price increases but residual costs hit margins; concentrated supplier market and advanced chip constraints limit supply.
- Position/trigger: no explicit buy/sell; five earnings checks: gross-margin outcome vs guide; holiday margin guidance; further price increases; Mac/iPad sales after hikes; management memory price outlook.
- Attribution: management statements, AP and MacRumors price reports, preview estimates, Bloomberg data, creator arithmetic and interpretations separate. ASR oddities marked uncertain.
- Countercase: revenue/iPhone growth, ecosystem loyalty, inventory carry and lower costs elsewhere soften shock; pricing power might erode if unit demand slips; crowding/valuation risk, not assertion Apple immune.

## Downstream safety

Keep summaries useful as private attributed research leads. Independently confirm material market/company claims against original filings, official sources or qualified BB observations before creating verified evidence. Cross-checking a reported price does not verify causal interpretation. Never label a summary a transcript, never fabricate a caption, never count it as reviewed-transcript sentiment or Market Motion coverage. Preserve exact video ID, access status, original clocks, provenance, remaining gaps and retrieval retry. Use existing Notion research delivery and authorized Supabase fallback; no automatic duplicate store.

## Manual benchmark runner and recovery priorities

Run from an authorised private checkout with existing installed dependencies. Dry run (no provider call):

    node --experimental-strip-types scripts/benchmark-creator-video-extraction.ts X6dNUHT552E baseline <configured-model> /private/path/baseline.json

Only after verifying included quota, use the same command with `--execute` and `GEMINI_BENCHMARK_INCLUDED_QUOTA_CONFIRMED=1` in the environment. Use a fresh private output path and the existing Gemini server credential; never paste it into the command or chat. Repeat with candidate only after a valid baseline, same model and video. No retries inside the runner. Receipts are UNSCORED until independently adjudicated; a structurally valid mock is not an actual video test. Do not commit raw model outputs. The exported production transport is unchanged; the manual runner reuses it. If the first short video is inaccessible, stop the benchmark and diagnose the provider before escalating to the other two.

### Observed reliability baseline — 30 Nov 2026 audit

Retained failed Gemini rows: 109 (39 timeout, 25 HTTP 429, 20 HTTP 400, 16 HTTP 503, eight unspecified HTTP status, one HTTP 403). Two summary-only status rows have no analysis payload; they are not valid successes. 100 failed-status rows now contain transcripts, so reuse ready content. These are row states, not request-level totals or provider availability probabilities. Recent saved receipts also show rate-limited Supadata, payment-blocked TranscriptAPI and unconfigured Chrome; some Supadata calls succeeded. No actual independent Gemini baseline/candidate output yet.

### Proposed next repairs (not enabled by this pilot)

1. Provider compatibility: on a short public video isolate request-format/model/media incompatibility from 429 quota and transient 503. Use official provider documentation and an allowed included-quota probe; do not guess why 400 occurred.
2. Failure-aware routing: respect Retry-After, avoid payment/auth/configuration failures until a real config or quota change, cap expensive rescue attempts and defer when execution headroom cannot support the call. Do not disable legitimate transcript recovery permanently or loosen eligibility. Reuse existing lease/queue; no second worker.
3. Check cache by exact video ID, then native/authorised caption and browser routes. Enable browser operator only after runtime configuration and actual readback. Keep priority slots for StockedUp, Wall Street Truthbombs and FXEvolution; do not expand creator roster or quota.
4. Route successful, accessible, structured summary claims into private attributed research leads; cross-check primary data before verified evidence admission. Preserve summary provenance and do not count it as recovered transcript or a verified sentiment vote. For chart-only insights record readable source date, instrument, axis and chart context; uncertain values are unknown.
5. Focus independent checks on incremental high-impact facts and disagreements, not all 50 potential claims. Deduplicate cross-creator topics; one checked fact can support several hypotheses. Record unresolved conditions and recheck only when a material new event or actual transcript arrives.
6. Track discovery, real transcript acquisition, usable summary payload, primary-source verification and Notion delivery independently; report fresh coverage and failure reasons. No successful status without payload/readback. Measure useful verified leads per included credit and elapsed time. Do not treat historical payload gaps as current success.
