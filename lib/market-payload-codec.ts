import { gzipSync, gunzipSync } from "node:zlib";

/** Lossless encoding relative to Next's existing JSON-cache contract.
 * No truncation, synthetic values, source merging or timestamp changes.
 * Cached data originates only from server-owned market loaders. */
export function packMarketPayload(value:unknown):string {
 return gzipSync(Buffer.from(JSON.stringify(value),"utf8"),{level:3}).toString("base64");
}
export function unpackMarketPayload<T>(value:string):T {
 return JSON.parse(gunzipSync(Buffer.from(value,"base64"),{maxOutputLength:64*1024*1024}).toString("utf8")) as T;
}
