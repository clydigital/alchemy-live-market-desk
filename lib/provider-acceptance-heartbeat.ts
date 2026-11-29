/**
 * This heartbeat confirms execution of the existing daily provider check,
 * not provider readiness, data freshness, or canonical downstream delivery.
 * Only accept the intended Healthchecks UUID endpoint. Never log the URL.
 */
export async function pingProviderAcceptance(
  value: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<"unconfigured" | "invalid" | "sent" | "failed"> {
  if (!value?.trim()) return "unconfigured";
  const endpoint = value.trim();
  if (!/^https:\/\/hc-ping\.com\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/i.test(endpoint)) return "invalid";
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
