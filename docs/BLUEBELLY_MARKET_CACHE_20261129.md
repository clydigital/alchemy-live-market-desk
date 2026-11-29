# Lossless market cache follow-up — 29 Nov 2026

Production commit b21493a2 returned final coverage receipts: sfo1 153/155 dated, 24/124 US current, 8 verified M20; iad1 143/155 dated, 22/124 US current, 7 verified M20. Both emitted no latest-price conflicts. Runtime logs independently reported unstable_cache rejecting a 4,861,680-byte item at the 2 MB limit. These are inconsistent reads, not a stable or complete recovery.

Encode existing large history and final-monitor cache values as gzip/base64 before Next serialisation. Preserve existing JSON semantics, complete histories, sources, session arguments, TTLs, bounds, concurrency and private/public separation. Do not compress at the expense of historical depth or falsify source freshness. Version cache keys to avoid mixing old object values and packed strings. Log encoded size by cache key; do not log contents. No new provider, polling or database schema.

Acceptance: full CI, then two final projection receipts for the expected session, no oversize warnings for packed keys, encoded sizes within budget and consistent public market observations. Provider lag may remain even if caching is repaired. Do not admit stale observations to PowerStack. No private investment data is included.
