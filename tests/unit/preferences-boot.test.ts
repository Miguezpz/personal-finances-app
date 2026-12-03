/**
 * Theme preference (Neon dark / Neon light) and the pre-paint boot script (SC-004): the stored locale, privacy mode
 * and theme are applied before the first paint, and the script never throws.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyTheme, PREFERENCES_BOOT_SCRIPT } from "@/store/effects";
import { DEFAULT_PREFERENCES, PREFERENCES_STORAGE_KEY, usePreferences } from "@/store/preferences";

function store(state: Record<string, unknown>) {
  localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ state, version: 1 }));
}

const root = () => document.documentElement;

beforeEach(() => {
  localStorage.clear();
  usePreferences.setState({ ...DEFAULT_PREFERENCES, hydrated: false });
  root().className = "";
  root().removeAttribute("lang");
  root().removeAttribute("style");
  delete root().dataset.privacy;
  document.head.innerHTML = "";
});

afterEach(() => {
  localStorage.clear();
});

describe("theme preference in the store", () => {
  it("defaults to dark", () => {
    expect(usePreferences.getState().theme).toBe("dark");
  });

  it("toggleTheme switches and persists", () => {
    usePreferences.getState().toggleTheme();
    expect(usePreferences.getState().theme).toBe("light");
    expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? "{}").state.theme).toBe(
      "light",
    );
    usePreferences.getState().toggleTheme();
    expect(usePreferences.getState().theme).toBe("dark");
  });

  it.each(["light", "dark"])("rehydrates a stored %s", async (theme) => {
    store({ theme });
    await usePreferences.persist.rehydrate();
    expect(usePreferences.getState().theme).toBe(theme);
  });

  it.each(["neon", "system", 3])(
    "an unknown or older stored theme (%s) keeps dark",
    async (theme) => {
      store({ theme });
      await usePreferences.persist.rehydrate();
      expect(usePreferences.getState().theme).toBe("dark");
    },
  );
});

describe("applyTheme", () => {
  it("light drops .dark, sets the light color scheme and theme color", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#0A0A0A">';
    root().classList.add("dark");
    applyTheme("light");
    expect(root().classList.contains("dark")).toBe(false);
    expect(root().style.colorScheme).toBe("light");
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(
      "#F5F5F0",
    );
  });

  it("dark adds .dark and the dark theme color", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#F5F5F0">';
    applyTheme("dark");
    expect(root().classList.contains("dark")).toBe(true);
    expect(root().style.colorScheme).toBe("dark");
    expect(document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content).toBe(
      "#0A0A0A",
    );
  });
});

describe("PREFERENCES_BOOT_SCRIPT (before the first paint)", () => {
  const run = () => new Function(PREFERENCES_BOOT_SCRIPT)();

  it("applies locale and privacy", () => {
    store({ locale: "es", privacyMode: true });
    run();
    expect(root().lang).toBe("es");
    expect(root().dataset.privacy).toBe("on");
  });

  it("defaults to EN, privacy off and dark", () => {
    run();
    expect(root().lang).toBe("en");
    expect(root().dataset.privacy).toBe("off");
    expect(root().classList.contains("dark")).toBe(true);
    expect(root().style.colorScheme).toBe("dark");
  });

  it("a stored light theme drops .dark", () => {
    root().classList.add("dark");
    store({ theme: "light" });
    run();
    expect(root().classList.contains("dark")).toBe(false);
    expect(root().style.colorScheme).toBe("light");
  });

  it.each(["dark", "neon", "system"])("a stored %s theme stays dark", (theme) => {
    store({ theme });
    run();
    expect(root().classList.contains("dark")).toBe(true);
  });

  it("never throws, even with unreadable storage", () => {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, "{not json");
    expect(run).not.toThrow();
    expect(root().lang).toBe("en");
    expect(root().classList.contains("dark")).toBe(true);
  });
});
