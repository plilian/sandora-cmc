import { describe, expect, it } from "vitest";
import { bpsOf, formatUsdc, parseUsdc, splitServicePrice } from "@/lib/money";

describe("money (integer atomic USDC)", () => {
  it("parses decimal strings without floating point", () => {
    expect(parseUsdc("0.15")).toBe(150_000n);
    expect(parseUsdc("1")).toBe(1_000_000n);
    expect(parseUsdc("0.000001")).toBe(1n);
    expect(parseUsdc(0.1 + 0.2)).toBe(300_000n);
  });

  it("rejects invalid or over-precise amounts", () => {
    expect(() => parseUsdc("0.0000001")).toThrow();
    expect(() => parseUsdc("-1")).toThrow();
    expect(() => parseUsdc("abc")).toThrow();
  });

  it("formats atomic units", () => {
    expect(formatUsdc(150_000n)).toBe("0.15");
    expect(formatUsdc(1_234_567_890n)).toBe("1,234.56789");
    expect(formatUsdc(0n)).toBe("0.00");
  });

  it("splits service price so creator + platform always equals the price", () => {
    for (const p of [1n, 7n, 150_000n, 123_457n, 999_999n]) {
      const s = splitServicePrice(p, 1000);
      expect(s.creator + s.platform).toBe(p);
    }
    expect(splitServicePrice(150_000n, 1000)).toEqual({ creator: 135_000n, platform: 15_000n });
    expect(bpsOf(5n, 1000)).toBe(1n);
  });
});
