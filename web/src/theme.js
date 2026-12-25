// Light / dark / system theme, remembered in this browser.
import { useEffect, useState } from "react";

const KEY = "forgeai-theme";
const media = () => window.matchMedia?.("(prefers-color-scheme: dark)");

function read() {
  try {
    return localStorage.getItem(KEY) || "system";
  } catch {
    return "system";
  }
}

export function applyTheme(choice) {
  const dark = choice === "dark" || (choice === "system" && media()?.matches);
  document.documentElement.classList.toggle("dark", !!dark);
}

export function useTheme() {
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
    if (theme !== "system") return undefined;
    const m = media();
    const onChange = () => applyTheme("system");
    m?.addEventListener?.("change", onChange);
    return () => m?.removeEventListener?.("change", onChange);
  }, [theme]);
  return [theme, setTheme];
}

applyTheme(read()); // before first paint, so there is no flash of the wrong theme
