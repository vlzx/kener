<script lang="ts">
  import { onMount } from "svelte";
  import type { TimestampStatusCount } from "$lib/server/types/db";
  import { formatDate } from "$lib/stores/datetime";
  import { t } from "$lib/stores/i18n";
  import { page } from "$app/state";

  interface Props {
    /** One entry per day, oldest first — the same series the bar timeline draws. */
    data: TimestampStatusCount[];
    height?: number;
    class?: string;
    subtitle?: string;
    hoveredIndex?: number | null;
  }

  let {
    data,
    height = 36,
    class: className = "",
    subtitle = "",
    hoveredIndex = $bindable<number | null>(null)
  }: Props = $props();
  const gradientId = $props.id();

  // Every card shares this axis, so a given curve height means the same uptime
  // on every card. A 0–100 axis turns a normal month of 99.x% into a flat line;
  // 80 keeps ordinary bad days inside the plot, and anything below is pinned to
  // the baseline and marked with a dot instead of being dropped.
  const Y_FLOOR = 80;
  const Y_CEIL = 100;
  const PAD = { top: 5, right: 0, bottom: 3, left: 0 };

  interface DayPoint {
    index: number;
    ts: number;
    uptime: number | null;
    downMinutes: number;
  }

  // Daily uptime with the same default formula as UptimeCalculator:
  // (up + maintenance + degraded) / (up + maintenance + degraded + down).
  let points = $derived.by<DayPoint[]>(() =>
    data.map((day, index) => {
      const total = day.countOfUp + day.countOfDown + day.countOfDegraded + day.countOfMaintenance;
      const available = day.countOfUp + day.countOfMaintenance + day.countOfDegraded;
      return {
        index,
        ts: day.ts,
        uptime: total === 0 ? null : (available / total) * 100,
        downMinutes: day.countOfDown
      };
    })
  );

  let drawn = $derived(points.filter((p) => p.uptime !== null));
  let hasData = $derived(drawn.length > 0);

  // Days without samples break the line instead of pretending the uptime was 0,
  // matching the grey "no data" bars underneath.
  let segments = $derived.by(() => {
    const out: DayPoint[][] = [];
    let current: DayPoint[] = [];
    for (const p of points) {
      if (p.uptime === null) {
        if (current.length > 0) out.push(current);
        current = [];
      } else {
        current.push(p);
      }
    }
    if (current.length > 0) out.push(current);
    return out;
  });

  // Caption range: the real min/max of the drawn days, not the axis bounds.
  let range = $derived.by(() => {
    if (!hasData) return { min: Y_FLOOR, max: Y_CEIL };
    return {
      min: Math.floor(Math.min(...drawn.map((p) => p.uptime!))),
      max: Math.ceil(Math.max(...drawn.map((p) => p.uptime!)))
    };
  });

  let lastDay = $derived(drawn.length > 0 ? drawn[drawn.length - 1] : null);

  let width = $state(0);
  let plot = $state<HTMLDivElement | null>(null);

  let plotW = $derived(Math.max(0, width - PAD.left - PAD.right));
  let plotH = $derived(Math.max(0, height - PAD.top - PAD.bottom));

  function xOf(index: number): number {
    if (points.length === 0) return PAD.left;
    return PAD.left + ((index + 0.5) / points.length) * plotW;
  }

  function yOf(uptime: number): number {
    const clamped = Math.min(Y_CEIL, Math.max(Y_FLOOR, uptime));
    return PAD.top + (1 - (clamped - Y_FLOOR) / (Y_CEIL - Y_FLOOR)) * plotH;
  }

  function isClipped(p: DayPoint): boolean {
    return p.uptime !== null && p.uptime < Y_FLOOR;
  }

  // Catmull-Rom-ish smoothing, with control points clamped to the segment's own
  // range so the curve never overshoots a day's value.
  function linePath(segment: DayPoint[]): string {
    if (segment.length === 0) return "";
    const pts = segment.map((p) => ({ x: xOf(p.index), y: yOf(p.uptime!) }));
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const prev = pts[i - 1] ?? pts[i];
      const from = pts[i];
      const to = pts[i + 1];
      const next = pts[i + 2] ?? to;
      const tension = 0.16;
      const low = Math.min(from.y, to.y);
      const high = Math.max(from.y, to.y);
      const c1x = from.x + (to.x - prev.x) * tension;
      const c1y = Math.min(high, Math.max(low, from.y + (to.y - prev.y) * tension));
      const c2x = to.x - (next.x - from.x) * tension;
      const c2y = Math.min(high, Math.max(low, to.y - (next.y - from.y) * tension));
      d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${to.x} ${to.y}`;
    }
    return d;
  }

  function areaPath(segment: DayPoint[]): string {
    if (segment.length < 2) return "";
    const bottom = PAD.top + plotH;
    const last = segment[segment.length - 1];
    const first = segment[0];
    return `${linePath(segment)} L ${xOf(last.index)} ${bottom} L ${xOf(first.index)} ${bottom} Z`;
  }

  function pointAt(clientX: number, rect: DOMRect): number | null {
    const x = clientX - rect.left;
    if (x < PAD.left || x > PAD.left + plotW || points.length === 0) return null;
    const index = Math.min(points.length - 1, Math.max(0, Math.floor(((x - PAD.left) / plotW) * points.length)));
    return points[index]?.uptime === null ? null : index;
  }

  let hovered = $derived(hoveredIndex !== null && points[hoveredIndex]?.uptime !== null ? points[hoveredIndex] : null);

  let readout = $derived.by(() => {
    const bounds = range.min === range.max ? `${range.max}%` : `${range.min}–${range.max}%`;
    if (!hovered) return bounds;
    const day = $formatDate(new Date(hovered.ts * 1000), page.data.dateAndTimeFormat.dateOnly);
    return `${day} · ${hovered.uptime!.toFixed(2)}%`;
  });

  let hoveredIsToday = $derived(!!(hovered && lastDay && hovered.index === lastDay.index));

  onMount(() => {
    if (!plot) return;
    const observer = new ResizeObserver(() => {
      width = plot?.clientWidth ?? 0;
    });
    observer.observe(plot);
    width = plot.clientWidth;
    return () => observer.disconnect();
  });
</script>

{#if hasData}
  <div class={className}>
    <div class="mb-1 flex items-baseline justify-between gap-2">
      <p class="text-muted-foreground flex min-w-0 items-baseline gap-1.5 truncate text-xs font-medium">
        <span>{$t("Daily Availability")}</span>
        {#if subtitle}
          <span class="text-muted-foreground/75 font-normal">· {subtitle}</span>
        {/if}
      </p>
      <p class="text-muted-foreground text-xs font-medium tabular-nums">
        {readout}{#if hoveredIsToday}
          · {$t("Now")}{/if}
      </p>
    </div>
    <div bind:this={plot} class="relative w-full" style="height: {height}px;">
      <svg
        {width}
        {height}
        viewBox="0 0 {width} {height}"
        class="block"
        role="img"
        aria-label="{$t('Daily Availability')} {range.min}–{range.max}%"
        onpointermove={(e) => (hoveredIndex = pointAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onpointerleave={() => (hoveredIndex = null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--up)" stop-opacity="0.18" />
            <stop offset="100%" stop-color="var(--up)" stop-opacity="0" />
          </linearGradient>
        </defs>
        <!-- 100% ceiling -->
        <line
          x1={PAD.left}
          x2={PAD.left + plotW}
          y1={yOf(Y_CEIL)}
          y2={yOf(Y_CEIL)}
          class="stroke-border/60"
          stroke-width="1"
          stroke-dasharray="2 4"
        />

        {#each segments as segment, i (i)}
          {#if segment.length === 1}
            <!-- A monitor probed on isolated days has one-point segments; a lone
                 M command would draw nothing, so give it a dot. -->
            <circle cx={xOf(segment[0].index)} cy={yOf(segment[0].uptime!)} r="2" fill="var(--up)" />
          {:else}
            <path d={areaPath(segment)} fill="url(#{gradientId})" />
          {/if}
          <path
            d={linePath(segment)}
            fill="none"
            stroke="var(--up)"
            stroke-width="1.5"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          {#each segment as p (p.index)}
            {#if isClipped(p)}
              <!-- Below the axis: pinned to the baseline, but still visible as a dot. -->
              <circle cx={xOf(p.index)} cy={yOf(Y_FLOOR)} r="2.4" fill="var(--down)" />
            {/if}
          {/each}
        {/each}

        {#if hovered}
          <line
            x1={xOf(hovered.index)}
            x2={xOf(hovered.index)}
            y1={PAD.top}
            y2={PAD.top + plotH}
            class="stroke-muted-foreground"
            stroke-width="1"
            stroke-dasharray="2 3"
          />
          <circle
            cx={xOf(hovered.index)}
            cy={yOf(hovered.uptime!)}
            r="3"
            fill={isClipped(hovered) ? "var(--down)" : "var(--up)"}
            class="stroke-background"
            stroke-width="1.5"
          />
        {/if}
      </svg>
    </div>
  </div>
{/if}
