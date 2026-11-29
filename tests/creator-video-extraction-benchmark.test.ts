import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { candidatePrompt, prepareBenchmark, runBenchmarkCase } from "../scripts/benchmark-creator-video-extraction.ts";

const doc = readFileSync(new URL("../docs/editorial/CREATOR_VIDEO_EXTRACTION_FIDELITY_BENCHMARK_V1.md", import.meta.url), "utf8");
const video = "X6dNUHT552E";
const fixture = {
  schemaVersion: "gemini-video-analysis/1",
  accessStatus: "full",
  mainThesis: "Mock thesis",
  directionalBias: "mixed",
  conviction: "medium",
  claims: [],
  uncertainty: [],
  contradictions: [],
  summary: "Mock only",
};
test("benchmark isolates the candidate section and excludes reference answers", () => {
  const prompt = candidatePrompt(doc);
  assert.match(prompt, /MECHANISM\/TRANSMISSION/);
  assert.doesNotMatch(prompt, /Blind evaluation protocol|Reference checks|35% from highs/);
  assert.throws(() => candidatePrompt("not a benchmark"));
  assert.throws(() => prepareBenchmark("other", "candidate", "test-model", doc));
  assert.throws(() => prepareBenchmark(video, "other", "test-model", doc));
  assert.throws(() => prepareBenchmark(video, "baseline", "", doc));
  assert.notEqual(prepareBenchmark(video, "baseline", "test-model", doc).promptSha256, prepareBenchmark(video, "candidate", "test-model", doc).promptSha256);
});
test("benchmark uses same validated transport once and does not claim a score", async () => {
  const input = prepareBenchmark(video, "candidate", "test-model", doc);
  const result = await runBenchmarkCase(input, "test-key", async request => {
    assert.equal(request.prompt, input.prompt);
    assert.equal(request.url, input.url);
    assert.equal(request.model, input.model);
    return JSON.stringify(fixture);
  });
  assert.equal(result.status, "UNSCORED");
  assert.equal(result.invocations, 1);
  assert.equal("prompt" in result, false);
  assert.doesNotMatch(JSON.stringify(result), /test-key/);
});
test("benchmark records errors without automatic retries or secret leakage", async () => {
  const input = prepareBenchmark(video, "baseline", "test-model", doc);
  const result = await runBenchmarkCase(input, "test-key", async () => { throw new Error("test-key"); });
  assert.equal(result.status, "FAILED");
  assert.equal(result.invocations, 1);
  assert.doesNotMatch(JSON.stringify(result), /test-key/);
});
