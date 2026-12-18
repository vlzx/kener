<script lang="ts">
  import * as Item from "$lib/components/ui/item/index.js";
  import { Skeleton } from "$lib/components/ui/skeleton/index.js";
  import * as Avatar from "$lib/components/ui/avatar/index.js";
  import * as Popover from "$lib/components/ui/popover/index.js";
  import InfoIcon from "@lucide/svelte/icons/info";
  import ICONS from "$lib/icons";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get.js";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { formatDate } from "$lib/stores/datetime";
  import {
    GetInitials,
    GetSslSecurityState,
    SslSecurityLabelKey,
    SslSecurityTextClass,
    FormatSslRemaining
  } from "$lib/clientTools.js";
  import { getSslNowMs } from "$lib/client/sslClock.svelte";
  import GroupMonitorPopover from "./GroupMonitorPopover.svelte";
  import { t } from "$lib/stores/i18n";
  import { page } from "$app/state";
  import UptimeTrendChart from "./UptimeTrendChart.svelte";

  interface Props {
    tag: string;
    prefetchedData?: MonitorBarResponse;
    prefetchedError?: string;
    groupChildTags?: string[];
    days?: number;
    endOfDayTodayAtTz?: number;
    compact?: boolean;
    grid?: boolean;
  }

  let {
    tag,
    prefetchedData,
    prefetchedError,
    groupChildTags = [],
    days,
    endOfDayTodayAtTz,
    compact = false,
    grid = false
  }: Props = $props();
  let data = $derived(prefetchedData ?? null);
  let error = $derived(prefetchedError ?? null);
  let loading = $derived(!data && !error);
  let hoveredDayIndex = $state<number | null>(null);
  let showGroupPopover = $derived(
    groupChildTags.length > 0 && typeof days === "number" && typeof endOfDayTodayAtTz === "number"
  );

  const STATUS_ICON = {
    UP: ICONS.UP,
    DOWN: ICONS.DOWN,
    DEGRADED: ICONS.DEGRADED,
    MAINTENANCE: ICONS.MAINTENANCE,
    NO_DATA: ICONS.MAINTENANCE
  } as const;

  const STATUS_STROKE = {
    UP: "stroke-up",
    DOWN: "stroke-down",
    DEGRADED: "stroke-degraded",
    MAINTENANCE: "stroke-maintenance",
    NO_DATA: "stroke-muted-foreground"
  } as const;

  function formatThresholdDuration(ms: number): string {
    if (ms < 1000) return `${ms} ms`;
    const seconds = ms / 1000;
    const value = Number.isInteger(seconds) ? String(seconds) : String(Number(seconds.toFixed(1)));
    return $t("Threshold seconds", { value });
  }

  function formatCheckInterval(seconds: number | undefined): string {
    if (!seconds || seconds <= 0) return "";
    if (seconds % 3600 === 0) {
      const hours = seconds / 3600;
      return $t(hours === 1 ? "Check interval 1 hour" : "Check interval %count hours", { count: String(hours) });
    }
    if (seconds % 60 === 0) {
      const minutes = seconds / 60;
      return $t(minutes === 1 ? "Check interval 1 minute" : "Check interval %count minutes", {
        count: String(minutes)
      });
    }
    return $t("Check interval %count seconds", { count: String(seconds) });
  }

  function formatCheckIntervalSentence(seconds: number | undefined): string {
    if (!seconds || seconds <= 0) return "";
    if (seconds % 3600 === 0) {
      const hours = seconds / 3600;
      return $t(hours === 1 ? "Check interval sentence 1 hour" : "Check interval sentence %count hours", {
        count: String(hours)
      });
    }
    if (seconds % 60 === 0) {
      const minutes = seconds / 60;
      return $t(minutes === 1 ? "Check interval sentence 1 minute" : "Check interval sentence %count minutes", {
        count: String(minutes)
      });
    }
    return $t("Check interval sentence %count seconds", { count: String(seconds) });
  }
</script>

<div>
  {#if loading}
    <!-- Skeleton loader -->
    <Item.Root class="items-start gap-y-2.5 {compact ? '' : 'pb-2.5'}">
      {#if !compact}
        <Item.Media variant="image" class="hidden sm:block">
          <Skeleton class="size-10 rounded-full" />
        </Item.Media>
      {/if}
      <Item.Content class="min-w-0 flex-1">
        <Skeleton class="mb-2 h-5 w-40 max-w-full" />
        <Skeleton class="h-4 w-56 max-w-full" />
      </Item.Content>
      <Item.Content class="order-3 w-full text-left sm:order-0 sm:w-auto sm:flex-none sm:text-right">
        <div class="flex flex-col items-start gap-1.5 sm:items-end">
          <Skeleton class="h-5 w-28" />
          <Skeleton class="h-3.5 w-20" />
        </div>
      </Item.Content>
    </Item.Root>
    {#if !compact}
      <div class="mx-auto flex w-full flex-col gap-1 px-4 pb-2">
        <div class="mb-1 flex items-baseline justify-between gap-2">
          <Skeleton class="h-4 w-16" />
          <Skeleton class="h-4 w-14" />
        </div>
        <Skeleton class="h-9 w-full rounded-lg" />
        <Skeleton class="my-1 h-8 w-full rounded-lg" />
        <div class="flex justify-between pt-0.5">
          <Skeleton class="h-4 w-20" />
          <Skeleton class="h-4 w-20" />
        </div>
      </div>
    {/if}
  {:else if error}
    <!-- Error state -->
    <div class="text-destructive p-4 text-center">
      <p>Failed to load monitor: {error}</p>
    </div>
  {:else if data}
    <!-- Loaded state -->
    {@const StatusIcon = STATUS_ICON[data.currentStatus]}
    {@const sslNowMs = getSslNowMs()}
    {@const sslSecurity =
      data.monitorType === "SSL" ? GetSslSecurityState(data.sslExpiresAt, sslNowMs, data.sslTrusted) : null}
    {@const sslRemainingLive = data.monitorType === "SSL" ? FormatSslRemaining(data.sslExpiresAt, sslNowMs) : ""}
    {@const uptime = data.uptime === "-" ? "—" : `${Number(data.uptime).toFixed(2)}%`}
    {@const checkIntervalLabel = formatCheckInterval(data.checkIntervalSeconds)}
    {@const checkIntervalSentence = formatCheckIntervalSentence(data.checkIntervalSeconds)}
    <Item.Root class="items-start gap-y-2.5 {compact ? '' : 'pb-2.5'}">
      {#if !compact}
        <Item.Media variant="image" class="hidden sm:block">
          <Avatar.Root class="size-10">
            {#if data.image}
              <Avatar.Image src={clientResolver(resolve, data.image)} alt={data.name} class="  " />
            {/if}
            <Avatar.Fallback>{GetInitials(data.name)}</Avatar.Fallback>
          </Avatar.Root>
        </Item.Media>
      {/if}
      <Item.Content class="min-w-0 flex-1">
        <Item.Title class="w-full truncate">
          <a class="hover:underline" href={clientResolver(resolve, `/monitors/${tag}`)}>{data.name}</a>
        </Item.Title>
        {#if data.description}
          <Item.Description class="line-clamp-2 wrap-break-word">{data.description}</Item.Description>
        {/if}
      </Item.Content>

      <Item.Content class="order-3 w-full text-left sm:order-0 sm:w-auto sm:flex-none sm:text-right">
        {#if data.monitorType === "SSL" && sslSecurity}
          <div class="flex flex-col items-start gap-0.5 sm:items-end">
            <div class="flex items-center gap-1.5">
              <StatusIcon class="{STATUS_STROKE[data.currentStatus]} {grid ? 'size-4.5' : 'size-5'} shrink-0" />
              <span
                class="{grid ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'} font-semibold {SslSecurityTextClass(
                  sslSecurity
                )}"
              >
                {$t(SslSecurityLabelKey(sslSecurity))}
              </span>
            </div>
            <span class="text-muted-foreground text-xs sm:text-right">
              {$t("Time Remaining")}: {sslRemainingLive || "—"}
            </span>
            {#if data.sslExpiresAt}
              <span class="text-muted-foreground text-[10px] leading-tight sm:text-right sm:text-xs">
                {$t("Expires At")}: {$formatDate(data.sslExpiresAt, "MMMM d, yyyy HH:mm:ss")}
              </span>
            {/if}
          </div>
        {:else}
          <Popover.Root>
            <Popover.Trigger
              class="group hover:bg-muted/60 -mx-2 -my-1.5 flex w-fit cursor-pointer flex-col items-start gap-1.5 rounded-xl px-2 py-1.5 text-left transition-colors focus-visible:outline-2 sm:items-end sm:text-right"
            >
              <span class="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
                <StatusIcon class="{STATUS_STROKE[data.currentStatus]} {grid ? 'size-4' : 'size-4.5'} shrink-0" />
                <span class="inline-flex items-baseline gap-1.5">
                  <span
                    class="{grid
                      ? 'text-base sm:text-lg'
                      : 'text-lg sm:text-xl'} leading-none font-semibold tracking-tight"
                  >
                    {uptime}
                  </span>
                  <span
                    class="text-muted-foreground group-hover:text-foreground inline-flex items-center gap-1 text-xs leading-none font-normal transition-colors"
                  >
                    {$t("Availability")}
                    <InfoIcon class="size-3 shrink-0" aria-hidden="true" />
                  </span>
                </span>
              </span>
              {#if data.avgLatency}
                <span
                  class="text-muted-foreground group-hover:text-foreground inline-flex items-baseline gap-1 text-xs leading-none whitespace-nowrap tabular-nums transition-colors"
                >
                  <span class="text-foreground font-medium">{data.avgLatency}</span>
                  <span
                    >{$t(data.latencyKind === "first-token" ? "Average First-Token Latency" : "Average Latency")}</span
                  >
                </span>
              {/if}
            </Popover.Trigger>
            <Popover.Content
              align="end"
              sideOffset={8}
              class="w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl text-sm"
            >
              <div class="space-y-1.5">
                <p class="font-semibold">{$t("How availability is calculated")}</p>
                <p class="bg-muted/50 rounded-lg px-2.5 py-2 text-xs leading-relaxed">
                  {$t("Default availability formula")}
                </p>
                <p class="text-muted-foreground text-xs leading-relaxed">
                  {$t("Availability statistics window")}{checkIntervalSentence}
                </p>
              </div>
              {#if data.latencyKind === "first-token"}
                <dl class="space-y-2 border-t pt-2.5 text-xs leading-relaxed">
                  <div class="space-y-0.5">
                    <dt class="inline-flex items-center gap-1.5 font-medium">
                      <span class="bg-degraded size-2 shrink-0 rounded-full" aria-hidden="true"></span>
                      {$t("DEGRADED")}
                    </dt>
                    <dd class="text-muted-foreground pl-3.5">
                      {#if data.probeThresholds}
                        {$t("Model degraded rule with threshold", {
                          degraded: formatThresholdDuration(data.probeThresholds.ttftDegradedMs)
                        })}
                      {:else}
                        {$t("Model degraded rule")}
                      {/if}
                    </dd>
                  </div>
                  <div class="space-y-0.5">
                    <dt class="inline-flex items-center gap-1.5 font-medium">
                      <span class="bg-down size-2 shrink-0 rounded-full" aria-hidden="true"></span>
                      {$t("DOWN")}
                    </dt>
                    <dd class="text-muted-foreground pl-3.5">
                      {#if data.probeThresholds}
                        {#if data.probeThresholds.timeoutMs && data.probeThresholds.ttftDownMs >= data.probeThresholds.timeoutMs}
                          {$t("Model down rule with timeout", {
                            timeout: formatThresholdDuration(data.probeThresholds.timeoutMs)
                          })}
                        {:else if data.probeThresholds.timeoutMs}
                          {$t("Model down rule with thresholds", {
                            timeout: formatThresholdDuration(data.probeThresholds.timeoutMs),
                            down: formatThresholdDuration(data.probeThresholds.ttftDownMs)
                          })}
                        {:else}
                          {$t("Model down rule with down threshold", {
                            down: formatThresholdDuration(data.probeThresholds.ttftDownMs)
                          })}
                        {/if}
                      {:else}
                        {$t("Model down rule")}
                      {/if}
                    </dd>
                  </div>
                  <div class="space-y-0.5 border-t pt-2">
                    <dt class="font-medium">{$t("Average First-Token Latency")}</dt>
                    <dd class="text-muted-foreground">{$t("Average First-Token Latency Description")}</dd>
                  </div>
                </dl>
                <p class="text-muted-foreground text-[11px] leading-relaxed">
                  {$t(data.probeThresholds ? "Probe results disclaimer" : "Model thresholds may vary")}
                </p>
              {:else}
                <p class="text-muted-foreground border-t pt-2.5 text-xs leading-relaxed">
                  {$t("Other monitor status rules")}
                </p>
              {/if}
            </Popover.Content>
          </Popover.Root>
        {/if}
      </Item.Content>
    </Item.Root>
    {#if !compact}
      <!-- Uptime curve and the status timeline share one frame and one x-axis:
           day N of the curve sits exactly above bar N. -->
      <div class="mx-auto flex w-full flex-col gap-1 px-4 pb-2">
        <UptimeTrendChart data={data.uptimeData} subtitle={checkIntervalLabel} bind:hoveredIndex={hoveredDayIndex} />
        <StatusBarCalendar
          data={data.uptimeData}
          monitorTag={tag}
          barHeight={32}
          radius={8}
          bind:hoveredIndex={hoveredDayIndex}
          tooltipPlacement="bottom"
        />
        <div class="flex min-w-0 justify-between gap-3 pt-0.5">
          <p class="text-muted-foreground min-w-0 truncate text-xs font-medium">
            {$formatDate(new Date(data.fromTimeStamp * 1000), page.data.dateAndTimeFormat.dateOnly)}
          </p>

          <p class="text-muted-foreground min-w-0 truncate text-right text-xs font-medium">
            {$formatDate(new Date(data.toTimeStamp * 1000), page.data.dateAndTimeFormat.dateOnly)}
          </p>
        </div>
      </div>
    {/if}
    {#if showGroupPopover}
      <div class="mt-2 flex justify-center gap-2 px-4">
        <GroupMonitorPopover
          tags={groupChildTags}
          days={days as number}
          endOfDayTodayAtTz={endOfDayTodayAtTz as number}
        >
          {$t("Included Monitors (%count)", { count: String(groupChildTags.length) })}
        </GroupMonitorPopover>
      </div>
    {/if}
  {/if}
</div>
