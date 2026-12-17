import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("rate limit environment validation", () => {
  it.each(["LOGIN_RATE_LIMIT_WINDOW_MS", "REGISTER_RATE_LIMIT_WINDOW_MS"])(
    "rejects an unsupported memory-store window in %s",
    async (key) => {
      vi.stubEnv(key, "2147483648");
      vi.resetModules();
      await expect(import("../src/config/env.js")).rejects.toThrow(key);
    },
  );

  it("uses deterministic test limits independent of the local environment file", async () => {
    const { env } = await import("../src/config/env.js");
    expect(env.REGISTER_RATE_LIMIT_MAX).toBe(5);
    expect(env.REGISTER_RATE_LIMIT_WINDOW_MS).toBe(3600000);
    expect(env.LOGIN_RATE_LIMIT_MAX).toBe(10);
    expect(env.LOGIN_RATE_LIMIT_WINDOW_MS).toBe(900000);
  });
});
