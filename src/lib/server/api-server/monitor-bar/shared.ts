import db from "$lib/server/db/db";
import GC from "$lib/global-constants";
import type { StatusType } from "$lib/types/status";
import type { MonitorRecord, MonitoringData, TimestampStatusCount } from "$lib/server/types/db";
import { UptimeCalculator } from "$lib/server/tool";
import type { MonitorBarResponse } from "./get";
import { resolveProbeThresholds } from "./probeRegistry";
import { ResolveSslExpiresAtMs } from "$lib/clientTools";
import { AttachSslCacheFields } from "$lib/server/controllers/monitorsController";

interface ParsedMonitorSettings {
  uptime_formula_numerator?: string;
  uptime_formula_denominator?: string;
}

const parseMonitorSettings = (value: string | null): ParsedMonitorSettings => {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as ParsedMonitorSettings;
    return parsed || {};
  } catch {
    return {};
  }
};

// Model probes put TTFT into Kener's latency field via their API eval.
function measuresFirstToken(monitor: MonitorRecord): boolean {
  if (monitor.monitor_type !== "API" || !monitor.type_data) return false;
  try {
    const evaluate = JSON.parse(monitor.type_data)?.eval;
    return typeof evaluate === "string" && /\bttft_ms\b/.test(evaluate);
  } catch {
    return false;
  }
}

/**
 * Extracts a fixed check interval in seconds from common cron expressions
 * (e.g. `* * * * *`, `*\/5 * * * *`, `0 * * * *`, `0 *\/2 * * *`).
 */
export function parseCronIntervalSeconds(cron: string | null | undefined): number | undefined {
  if (!cron) return undefined;
  const parts = cron.trim().split(/\s+/);
  if (parts.length === 5) {
    const [min, hour, dom, mon, dow] = parts;
    if (dom !== "*" || mon !== "*" || dow !== "*") return undefined;
    if (/^\d+$/.test(min)) {
      if (hour === "*" || hour === "*/1") return 3600;
      const hourStep = hour.match(/^\*\/(\d+)$/);
      if (hourStep) {
        const n = Number(hourStep[1]);
        return n > 0 ? n * 3600 : undefined;
      }
      return undefined;
    }
    if (hour === "*") {
      if (min === "*" || min === "*/1") return 60;
      const minStep = min.match(/^\*\/(\d+)$/);
      if (minStep) {
        const n = Number(minStep[1]);
        return n > 0 ? n * 60 : undefined;
      }
    }
    return undefined;
  }
  if (parts.length === 6) {
    const [sec, min, hour, dom, mon, dow] = parts;
    if (min === "*" && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
      if (sec === "*" || sec === "*/1") return 1;
      const secStep = sec.match(/^\*\/(\d+)$/);
      if (secStep) {
        const n = Number(secStep[1]);
        return n > 0 ? n : undefined;
      }
    }
  }
  return undefined;
}

/**
 * Parses an integer query param, falling back when it is missing or not a whole
 * integer (e.g. "NaN", "30abc", "1.5").
 *
 * Digit strings too large for an exact integer ("9".repeat(21)) also fall back:
 * they survive the pattern but `parseInt` returns 1e21, and `days` is used as a
 * loop bound in `fillMissingUptimeData`.
 */
export const parseIntParam = (value: string | null, fallback: number): number => {
  const trimmed = value?.trim();
  if (!trimmed || !/^[+-]?\d+$/.test(trimmed)) return fallback;
  const parsed = parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : fallback;
};

const fillMissingUptimeData = (
  rawUptimeData: TimestampStatusCount[],
  startTime: number,
  days: number,
): TimestampStatusCount[] => {
  const uptimeData: TimestampStatusCount[] = [];
  const uptimeDataMap = new Map(rawUptimeData.map((d) => [d.ts, d]));

  for (let i = 0; i < days; i++) {
    const ts = startTime + i * 86400;
    const data = uptimeDataMap.get(ts);
    if (data) {
      uptimeData.push(data);
    } else {
      uptimeData.push({
        ts,
        countOfUp: 0,
        countOfDown: 0,
        countOfDegraded: 0,
        countOfMaintenance: 0,
        avgLatency: 0,
        maxLatency: 0,
        minLatency: 0,
      });
    }
  }

  return uptimeData;
};

export const buildMonitorBarResponse = async (
  monitor: MonitorRecord,
  days: number,
  endOfDayTodayAtTz: number,
  latestStatus?: StatusType,
): Promise<MonitorBarResponse> => {
  const startTime = endOfDayTodayAtTz - days * 24 * 60 * 60;
  const isSsl = monitor.monitor_type === "SSL";
  const [rawUptimeData, latestData] = await Promise.all([
    db.getStatusCountsByInterval(monitor.tag, startTime, 86400, days),
    latestStatus && !isSsl ? Promise.resolve(null) : db.getLatestMonitoringData(monitor.tag),
  ]);
  const latest = isSsl ? await AttachSslCacheFields(latestData) : latestData;

  return buildMonitorBarResponseFromRawData(
    monitor,
    rawUptimeData,
    days,
    endOfDayTodayAtTz,
    latestStatus || (latest?.status as StatusType) || GC.NO_DATA,
    latest,
  );
};

export const buildMonitorBarResponseFromRawData = (
  monitor: MonitorRecord,
  rawUptimeData: TimestampStatusCount[],
  days: number,
  endOfDayTodayAtTz: number,
  latestStatus?: StatusType,
  latestData?: MonitoringData | null,
): MonitorBarResponse => {
  const startTime = endOfDayTodayAtTz - days * 24 * 60 * 60;
  const isSsl = monitor.monitor_type === "SSL";
  const monitorSettings = parseMonitorSettings(monitor.monitor_settings_json);
  const uptimeCalculationResult = UptimeCalculator(
    rawUptimeData,
    monitorSettings.uptime_formula_numerator,
    monitorSettings.uptime_formula_denominator,
  );
  const isFirstToken = measuresFirstToken(monitor);
  const probeThresholds = isFirstToken ? resolveProbeThresholds(monitor) : null;
  const checkIntervalSeconds = parseCronIntervalSeconds(monitor.cron);

  return {
    name: monitor.name,
    description: monitor.description || "",
    image: monitor.image || null,
    currentStatus: latestStatus || GC.NO_DATA,
    uptime: uptimeCalculationResult.uptime,
    uptimeData: fillMissingUptimeData(rawUptimeData, startTime, days),
    fromTimeStamp: startTime,
    toTimeStamp: endOfDayTodayAtTz - 1,
    avgLatency: uptimeCalculationResult.avgLatency,
    ...(isFirstToken ? { latencyKind: "first-token" } : {}),
    ...(probeThresholds ? { probeThresholds } : {}),
    ...(checkIntervalSeconds !== undefined ? { checkIntervalSeconds } : {}),
    maxLatency: uptimeCalculationResult.maxLatency,
    minLatency: uptimeCalculationResult.minLatency,
    monitorType: monitor.monitor_type,
    sslExpiresAt: isSsl ? ResolveSslExpiresAtMs(latestData) : null,
    sslTrusted: isSsl ? (latestData?.cert_trusted ?? null) : null,
    issuerCn: isSsl ? (latestData?.issuer_cn ?? null) : null,
    issuerO: isSsl ? (latestData?.issuer_o ?? null) : null,
  };
};
