"use client";

/**
 * Neon dark ↔ Neon light switch. A toggle button (aria-pressed = light on), like PrivacyToggle. The choice persists
 * on the device and is applied by <PreferencesEffects />; the inline boot script applies it before the first paint
 * on the next visit.
 */
import { Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { selectTheme, usePreferences } from "@/store/preferences";

export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("theme");
  const theme = usePreferences(selectTheme);
  const toggle = usePreferences((s) => s.toggleTheme);
  const light = theme === "light";
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-pressed={light}
      aria-label={t("toggle")}
      title={`${t("label")}: ${t(theme)}`}
      onClick={toggle}
      data-testid="theme-toggle"
      {...(className ? { className } : {})}
    >
      {light ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
    </Button>
  );
}
