import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
import { i18n } from "$lib/stores/i18n";
import MonitorBar from "./MonitorBar.svelte";

const data: MonitorBarResponse = {
  name: "Test monitor",
  description: "",
  image: null,
  currentStatus: "UP",
  uptime: "99.9243",
  avgLatency: "1.38s",
  minLatency: "",
  maxLatency: "",
  uptimeData: [],
  fromTimeStamp: 0,
  toTimeStamp: 0,
};

afterEach(() => i18n.reset());

describe("MonitorBar summary", () => {
  it("rounds availability to two decimals and labels first-token latency", async () => {
    await i18n.loadTranslations("zh-CN");
    const screen = await render(MonitorBar, {
      tag: "model",
      compact: true,
      prefetchedData: { ...data, latencyKind: "first-token" },
    });
    const availabilityButton = screen.getByRole("button", { name: "99.92% 可用率 1.38s 平均 TTFT" });
    await expect.element(availabilityButton).toBeVisible();
    const ttftLabel = screen.getByText("平均 TTFT", { exact: true });
    await expect.element(ttftLabel).toBeVisible();
    await expect.element(ttftLabel).not.toHaveAttribute("title");
    await expect.element(screen.getByText("1.38s", { exact: true })).toBeVisible();
    await availabilityButton.click();
    await expect.element(screen.getByText("可用率是怎么算的？")).toBeVisible();
    await expect.element(screen.getByText(/已记录的探测总次数/)).toBeVisible();
    await expect.element(screen.getByText(/默认 5 秒/)).toBeVisible();
    await expect.element(screen.getByText(/未收到有效回答/)).toBeVisible();
    await expect.element(screen.getByText("从发出请求到收到第一段回答内容的平均时间。")).toBeVisible();
  });

  it("displays real probe thresholds when provided by llm-probe registry", async () => {
    await i18n.loadTranslations("zh-CN");
    const screen = await render(MonitorBar, {
      tag: "gpt-6-luna",
      compact: true,
      prefetchedData: {
        ...data,
        latencyKind: "first-token",
        probeThresholds: {
          ttftDegradedMs: 5000,
          ttftDownMs: 300000,
          timeoutMs: 60000,
        },
        checkIntervalSeconds: 60,
      },
    });
    await screen.getByRole("button", { name: "99.92% 可用率 1.38s 平均 TTFT" }).click();
    await expect.element(screen.getByText(/当前监控项每 1 分钟探测一次/)).toBeVisible();
    await expect.element(screen.getByText(/首 Token 延迟（TTFT）超过 5 秒/)).toBeVisible();
    await expect.element(screen.getByText(/探测超时（60 秒）/)).toBeVisible();
    await expect.element(screen.getByText(/首 Token 延迟超过 300 秒/)).not.toBeInTheDocument();
  });

  it("pads whole percentages and labels other latency without calling it first-token latency", async () => {
    await i18n.loadTranslations("zh-CN");
    const screen = await render(MonitorBar, {
      tag: "service",
      compact: true,
      prefetchedData: { ...data, uptime: "100" },
    });
    const availabilityButton = screen.getByRole("button", { name: "100.00% 可用率 1.38s 平均延迟" });
    await expect.element(availabilityButton).toBeVisible();
    await expect.element(screen.getByText("平均延迟", { exact: true })).toBeVisible();
    await expect.element(screen.getByText("1.38s", { exact: true })).toBeVisible();
    await availabilityButton.click();
    await expect.element(screen.getByText(/取决于该监控项的探测配置/)).toBeVisible();
    await expect.element(screen.getByText(/默认 5 秒/)).not.toBeInTheDocument();
  });
});
