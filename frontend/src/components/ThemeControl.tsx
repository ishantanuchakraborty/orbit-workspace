import { useEffect, useLayoutEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type Theme = "system" | "light" | "dark";
const THEME_KEY = "orbit-appearance";

function parseTheme(value: string | null): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

function readTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return "system";
  }
}

export default function ThemeControl() {
  const [theme, setTheme] = useState<Theme>(readTheme);

  // Apply at the document root so dialogs and native form controls share the
  // workspace theme. Unmounting Layout leaves public links and login as before.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      root.dataset.orbitTheme = theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    apply();
    if (theme === "system") media.addEventListener("change", apply);
    return () => {
      media.removeEventListener("change", apply);
      delete root.dataset.orbitTheme;
    };
  }, [theme]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_KEY || event.key === null) setTheme(readTheme());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const Icon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  return (
    <label className="flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-surface pl-2.5 text-neutral-600">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="sr-only">Appearance</span>
      <select
        className="h-9 rounded-r-lg bg-surface pr-1 text-sm font-medium text-neutral-800"
        value={theme}
        onChange={(event) => {
          const next = parseTheme(event.target.value);
          setTheme(next);
          try { localStorage.setItem(THEME_KEY, next); } catch { /* Still works for this visit. */ }
        }}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
