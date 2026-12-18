import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { clearProbeRegistryCache, resolveProbeThresholds } from "./probeRegistry";

const tmpDirs: string[] = [];

function writeTempRegistry(yamlText: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kener-probe-registry-"));
  tmpDirs.push(dir);
  const file = path.join(dir, "registry.yaml");
  fs.writeFileSync(file, yamlText, "utf8");
  return file;
}

afterEach(() => {
  clearProbeRegistryCache();
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveProbeThresholds", () => {
  it("resolves global defaults, per-model overrides, and high-frequency probe timeout", () => {
    const registryFile = writeTempRegistry(`
probe:
  timeout_ms: 240000
thresholds:
  ttft_degraded_ms: 5000
  ttft_down_ms: 300000
models:
  - slug: deepseek-v4-1-flash
    kener_tag: deepseek-v4-1-flash
  - slug: gpt-6-luna
    kener_tag: gpt-6-luna
    thresholds:
      ttft_degraded_ms: 8000
    high_frequency:
      probe_timeout_ms: 60000
  - slug: custom-slug
    kener_tag: other-tag
    thresholds:
      ttft_degraded_ms: 3000
      ttft_down_ms: 120000
`);

    expect(
      resolveProbeThresholds({ tag: "deepseek-v4-1-flash", monitor_type: "API", type_data: "{}" }, registryFile),
    ).toEqual({
      ttftDegradedMs: 5000,
      ttftDownMs: 300000,
      timeoutMs: 240000,
    });

    expect(resolveProbeThresholds({ tag: "gpt-6-luna", monitor_type: "API", type_data: "{}" }, registryFile)).toEqual({
      ttftDegradedMs: 8000,
      ttftDownMs: 300000,
      timeoutMs: 60000,
    });

    // Falls back to slug extracted from type_data.url when kener_tag differs
    expect(
      resolveProbeThresholds(
        {
          tag: "unmatched-tag",
          monitor_type: "API",
          type_data: JSON.stringify({ url: "http://llm-probe:8080/v1/probe/custom-slug" }),
        },
        registryFile,
      ),
    ).toEqual({
      ttftDegradedMs: 3000,
      ttftDownMs: 120000,
      timeoutMs: 240000,
    });
  });

  it("returns null when registry path is unset or missing", () => {
    expect(
      resolveProbeThresholds(
        { tag: "deepseek-v4-1-flash", monitor_type: "API", type_data: "{}" },
        "/nonexistent/registry.yaml",
      ),
    ).toBeNull();
  });
});
