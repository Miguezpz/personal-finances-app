/**
 * The pre-paint boot script (SC-004): applies the stored locale and privacy mode before the first paint, and never
 * throws. Neon is the only theme (`.dark` is static on <html>), so the script doesn't touch the theme.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PREFERENCES_BOOT_SCRIPT } from "@/store/effects";
import { PREFERENCES_STORAGE_KEY } from "@/store/preferences";

function store(state: Record<string, unknown>) {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
}

const root = () => document.documentElement;

beforeEach(() => {
  localStorage.clear();
  root().className = "";
  root().removeAttribute("lang");
  delete root().dataset.privacy;
});

afterEach(() => {
  localStorage.clear();
});

describe("PREFERENCES_BOOT_SCRIPT (before the first paint)", () => {
  const run = () => new Function(PREFERENCES_BOOT_SCRIPT)();

  it("applies locale and privacy", () => {
    store({ locale: "es", privacyMode: true });
    run();
    expect(root().lang).toBe("es");
    expect(root().dataset.privacy).toBe("on");
  });

  it("defaults to EN with privacy off", () => {
    run();
    expect(root().lang).toBe("en");
    expect(root().dataset.privacy).toBe("off");
  });

  it("a stored theme from older versions is ignored", () => {
    store({ locale: "en", theme: "light" });
    run();
    expect(root().classList.length).toBe(0);
  });

  it("never throws, even with unreadable storage", () => {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, "{not json");
    expect(run).not.toThrow();
    expect(root().lang).toBe("en");
  });
});
