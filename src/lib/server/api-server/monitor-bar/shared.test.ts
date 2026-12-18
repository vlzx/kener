import { describe, expect, it } from "vitest";
import { parseCronIntervalSeconds } from "./shared";

describe("parseCronIntervalSeconds", () => {
  it("parses minute and hour step crons", () => {
    expect(parseCronIntervalSeconds("* * * * *")).toBe(60);
    expect(parseCronIntervalSeconds("*/1 * * * *")).toBe(60);
    expect(parseCronIntervalSeconds("*/5 * * * *")).toBe(300);
    expect(parseCronIntervalSeconds("0 * * * *")).toBe(3600);
    expect(parseCronIntervalSeconds("0 */2 * * *")).toBe(7200);
    expect(parseCronIntervalSeconds("*/30 * * * * *")).toBe(30);
  });

  it("returns undefined for complex or empty crons", () => {
    expect(parseCronIntervalSeconds(null)).toBeUndefined();
    expect(parseCronIntervalSeconds("")).toBeUndefined();
    expect(parseCronIntervalSeconds("0 9 * * 1-5")).toBeUndefined();
  });
});
