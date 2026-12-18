import fs from "node:fs";
// @ts-expect-error js-yaml has no bundled type declarations
import yaml from "js-yaml";
import type { MonitorRecord } from "$lib/server/types/db";

export interface ProbeThresholds {
  ttftDegradedMs: number;
  ttftDownMs: number;
  timeoutMs?: number;
}

interface RawThresholds {
  ttft_degraded_ms?: unknown;
  ttft_down_ms?: unknown;
}

interface RawModelEntry {
  slug?: unknown;
  kener_tag?: unknown;
  thresholds?: RawThresholds;
  high_frequency?: {
    probe_timeout_ms?: unknown;
  };
}

interface RawRegistry {
  probe?: {
    timeout_ms?: unknown;
  };
  thresholds?: RawThresholds;
  models?: unknown;
}

interface ParsedRegistryCache {
  path: string;
  mtimeMs: number;
  byKenerTag: Map<string, ProbeThresholds>;
  bySlug: Map<string, ProbeThresholds>;
}

let cache: ParsedRegistryCache | null = null;

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function parseRegistryFile(filePath: string, mtimeMs: number): ParsedRegistryCache {
  const byKenerTag = new Map<string, ProbeThresholds>();
  const bySlug = new Map<string, ProbeThresholds>();

  const content = fs.readFileSync(filePath, "utf8");
  const doc = yaml.load(content) as RawRegistry | null;
  if (!doc || typeof doc !== "object") {
    return { path: filePath, mtimeMs, byKenerTag, bySlug };
  }

  const globalDegraded = positiveNumber(doc.thresholds?.ttft_degraded_ms);
  const globalDown = positiveNumber(doc.thresholds?.ttft_down_ms);
  const globalTimeout = positiveNumber(doc.probe?.timeout_ms);

  const models = Array.isArray(doc.models) ? (doc.models as RawModelEntry[]) : [];
  for (const model of models) {
    if (!model || typeof model !== "object") continue;
    const ttftDegradedMs = positiveNumber(model.thresholds?.ttft_degraded_ms) ?? globalDegraded;
    const ttftDownMs = positiveNumber(model.thresholds?.ttft_down_ms) ?? globalDown;
    if (ttftDegradedMs === undefined || ttftDownMs === undefined) continue;

    const timeoutMs = positiveNumber(model.high_frequency?.probe_timeout_ms) ?? globalTimeout;
    const thresholds: ProbeThresholds = {
      ttftDegradedMs,
      ttftDownMs,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    };

    if (typeof model.kener_tag === "string" && model.kener_tag.trim()) {
      byKenerTag.set(model.kener_tag.trim(), thresholds);
    }
    if (typeof model.slug === "string" && model.slug.trim()) {
      bySlug.set(model.slug.trim(), thresholds);
    }
  }

  return { path: filePath, mtimeMs, byKenerTag, bySlug };
}

function loadRegistryCache(filePath: string): ParsedRegistryCache | null {
  try {
    const stat = fs.statSync(filePath);
    if (cache && cache.path === filePath && cache.mtimeMs === stat.mtimeMs) {
      return cache;
    }
    cache = parseRegistryFile(filePath, stat.mtimeMs);
    return cache;
  } catch {
    return null;
  }
}

function extractProbeSlugFromTypeData(typeData: string | null | undefined): string | null {
  if (!typeData) return null;
  try {
    const url = JSON.parse(typeData)?.url;
    if (typeof url !== "string") return null;
    const match = url.match(/\/v1\/probe\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

export function resolveProbeThresholds(
  monitor: Pick<MonitorRecord, "tag" | "monitor_type" | "type_data">,
  registryPath?: string,
): ProbeThresholds | null {
  if (monitor.monitor_type !== "API") return null;
  const filePath = (registryPath ?? process.env.LLM_PROBE_REGISTRY_PATH ?? "").trim();
  if (!filePath) return null;

  const parsed = loadRegistryCache(filePath);
  if (!parsed) return null;

  const byTag = parsed.byKenerTag.get(monitor.tag);
  if (byTag) return byTag;

  const slugFromUrl = extractProbeSlugFromTypeData(monitor.type_data);
  if (slugFromUrl) {
    const byUrlSlug = parsed.bySlug.get(slugFromUrl);
    if (byUrlSlug) return byUrlSlug;
  }

  return parsed.bySlug.get(monitor.tag) ?? null;
}

export function clearProbeRegistryCache(): void {
  cache = null;
}
