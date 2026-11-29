import {unstable_cache} from "next/cache";
import {packMarketPayload,unpackMarketPayload} from "./market-payload-codec";

/** Keep the same cache arguments, scope and TTL, but encode the JSON as gzip
 * before Next writes the data cache (2 MB item limit). Each caller owns a
 * distinct, versioned key. No additional data acquisition or scheduler. */
export function cacheMarketPayload<A extends unknown[],T>(loader:(...args:A)=>Promise<T>,key:string,revalidate:number):(...args:A)=>Promise<T>{
 const read=unstable_cache(async(...args:A)=>{
  const payload=await loader(...args);
  const packed=packMarketPayload(payload);
  const bytes=Buffer.byteLength(JSON.stringify(packed),"utf8");
  console.info(JSON.stringify({event:"bb_market_cache_payload",key,encodedBytes:bytes,withinBudget:bytes<1_900_000}));
  return packed;
 },[key],{revalidate});
 return async(...args:A)=>unpackMarketPayload<T>(await read(...args));
}
