import { createHash } from "node:crypto";
import { readFileSync, openSync, closeSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  analysePublicYouTubeVideo,
  createGeminiVideoInteractionRunner,
  GEMINI_VIDEO_ANALYSIS_PROMPT,
  GeminiVideoAnalysisError,
  type GeminiVideoInteractionRunner,
} from "../lib/gemini-video-analysis.ts";

export const BENCHMARK_IDS = ["X6dNUHT552E", "fCEY_9vg6Xk", "s4sZdOCsJGw"] as const;
export type Variant = "baseline" | "candidate";

export function candidatePrompt(document: string): string {
  const start = "## Candidate prompt (one video, one structured request)";
  const end = "## Blind evaluation protocol";
  const a = document.indexOf(start);
  const b = document.indexOf(end, a + start.length);
  if (a < 0 || b <= a) throw new Error("Candidate section unavailable");
  const prompt = document.slice(a + start.length, b).trim();
  if (!prompt || prompt.includes("Reference checks")) throw new Error("Invalid candidate section");
  return prompt;
}

export function prepareBenchmark(videoId: string, variant: string, model: string, document: string) {
  if (!(BENCHMARK_IDS as readonly string[]).includes(videoId)) throw new Error("Use an approved benchmark video ID");
  if (variant !== "baseline" && variant !== "candidate") throw new Error("Variant must be baseline or candidate");
  if (!model.trim()) throw new Error("Set the same explicit model for both variants");
  const prompt = variant === "baseline" ? GEMINI_VIDEO_ANALYSIS_PROMPT : candidatePrompt(document);
  return {
    videoId, variant: variant as Variant, model: model.trim(),
    url: "https://www.youtube.com/watch?v=" + videoId,
    prompt,
    promptSha256: createHash("sha256").update(prompt).digest("hex"),
  };
}

export async function runBenchmarkCase(
  input: ReturnType<typeof prepareBenchmark>,
  apiKey: string,
  runner: GeminiVideoInteractionRunner,
) {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const { prompt, ...identity } = input;
  let invocations = 0;
  try {
    const result = await analysePublicYouTubeVideo(
      { url: identity.url, model: identity.model, apiKey },
      { runInteraction: async (request) => {
        if (++invocations > 1) throw new Error("Benchmark call budget exceeded");
        return runner({ ...request, prompt });
      } },
    );
    return {
      ...identity, startedAt, elapsedMs: Date.now() - started, invocations,
      status: "UNSCORED" as const, result,
    };
  } catch (error) {
    return {
      ...identity, startedAt, elapsedMs: Date.now() - started, invocations,
      status: "FAILED" as const,
      errorCode: error instanceof GeminiVideoAnalysisError ? error.code : "benchmark_error",
      // No raw errors, request details or credentials.
    };
  }
}

async function main() {
  const [videoId = "", variant = "", model = "", output = "", ...flags] = process.argv.slice(2);
  const doc = readFileSync(new URL("../docs/editorial/CREATOR_VIDEO_EXTRACTION_FIDELITY_BENCHMARK_V1.md", import.meta.url), "utf8");
  const input = prepareBenchmark(videoId, variant, model, doc);
  if (!flags.includes("--execute")) {
    const { prompt, ...identity } = input;
    console.log(JSON.stringify({ ...identity, status: "NOT_RUN", reason: "Dry run; no provider request" }, null, 2));
    return;
  }
  if (flags.some(flag => flag !== "--execute") || process.env.GEMINI_BENCHMARK_INCLUDED_QUOTA_CONFIRMED !== "1") {
    throw new Error("Verify included quota and set GEMINI_BENCHMARK_INCLUDED_QUOTA_CONFIRMED=1 before execution");
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !output) throw new Error("Existing Gemini key and a new private local output path required");
  // Reserve output before any paid-capable call. Never overwrite an existing receipt.
  const fd = openSync(output, "wx", 0o600);
  try {
    const receipt = await runBenchmarkCase(input, apiKey, createGeminiVideoInteractionRunner(apiKey));
    writeFileSync(fd, JSON.stringify(receipt, null, 2) + "\n");
    console.log(JSON.stringify({ videoId, variant, status: receipt.status, invocations: receipt.invocations }));
    if (receipt.status === "FAILED") process.exitCode = 1;
  } finally { closeSync(fd); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Benchmark stopped: invalid input, quota not confirmed, or local output unavailable.");
    process.exitCode = 1;
  });
}
