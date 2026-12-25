import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ResolvedTheme, ThemePreference } from "./theme";

/** Gives the native title bar and menu bar the app's theme; "system" leaves them to the OS. */
export function matchWindowTheme(pref: ThemePreference, resolved: ResolvedTheme) {
  // getCurrentWindow throws outside Tauri (the plain browser dev page).
  try { getCurrentWindow().setTheme(pref === "system" ? null : resolved).catch(() => {}); } catch { /* not in the app */ }
}
