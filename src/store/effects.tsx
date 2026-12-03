"use client";

/**
 * Side effects of the preferences (T047), kept OUT of the store (contracts/ui-store.ts):
 *   <html lang>            ← locale
 *   <html data-privacy>    ← 'on' | 'off'  (CSS blurs .money when on)
 *   cookie NEXT_LOCALE     ← locale (first-visit fallback for the inline pre-paint script)
 *   <html class="dark">, color-scheme, <meta name="theme-color"> ← theme
 * Plus connectivity → ui.offline.
 */
import { useEffect } from "react";
import { useUi } from "./ui";
import {
  hydratePreferences,
  LOCALE_COOKIE,
  usePreferences,
  type PersistedPreferences,
  type Theme,
} from "./preferences";

const ONE_YEAR = 60 * 60 * 24 * 365;

export function applyPreferences(prefs: Pick<PersistedPreferences, "locale" | "privacyMode">) {
  const root = document.documentElement;
  root.lang = prefs.locale;
  root.dataset.privacy = prefs.privacyMode ? "on" : "off";
  document.cookie = `${LOCALE_COOKIE}=${prefs.locale}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
}

/** Browser UI color of each theme (`viewport.themeColor` in src/app/layout.tsx starts with the dark one). */
export const THEME_COLORS: Record<Theme, string> = { dark: "#0A0A0A", light: "#F5F5F0" };

/** Applies a theme to <html>: Neon dark keeps `.dark` (so every `dark:` variant applies), Neon light drops it. */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = THEME_COLORS[theme];
  }
}

export function PreferencesEffects() {
  useEffect(() => {
    void hydratePreferences().then(() => applyPreferences(usePreferences.getState()));
    return usePreferences.subscribe((state, prev) => {
      if (!state.hydrated) return;
      if (
        state.locale !== prev.locale ||
        state.privacyMode !== prev.privacyMode ||
        !prev.hydrated
      ) {
        applyPreferences(state);
      }
    });
  }, []);

  // Theme: applied after hydration and on every change (the boot script already applied the stored one).
  useEffect(
    () =>
      usePreferences.subscribe((state, prev) => {
        if (state.hydrated && (state.theme !== prev.theme || !prev.hydrated))
          applyTheme(state.theme);
      }),
    [],
  );

  useEffect(() => {
    const setOffline = useUi.getState().setOffline;
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return null;
}

/**
 * Inline <head> script (runs before first paint, see Next "Preventing flash before hydration"):
 * applies the stored locale, privacy mode and theme to <html> so a reload never flashes amounts, the wrong language
 * or the wrong theme (SC-004). Falls back to the NEXT_LOCALE cookie, then to EN; the theme is dark unless "light"
 * is stored (same default as DEFAULT_PREFERENCES).
 */
export const PREFERENCES_BOOT_SCRIPT = `(function(){try{var d=document.documentElement,l="en",p=false,t="dark";try{var s=JSON.parse(localStorage.getItem("pfa:prefs:v1")||"null");if(s&&s.state){if(s.state.locale==="en"||s.state.locale==="es")l=s.state.locale;p=s.state.privacyMode===true;if(s.state.theme==="light")t="light";}else{var m=/(?:^|;\\s*)NEXT_LOCALE=(en|es)/.exec(document.cookie);if(m)l=m[1];}}catch(e){}d.classList.toggle("dark",t==="dark");d.style.colorScheme=t;d.lang=l;d.dataset.privacy=p?"on":"off";document.title=l==="es"?"Finanzas Personales":"Personal Finances";}catch(e){}})();`;
