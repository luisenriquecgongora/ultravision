/** Newest release compared with the running app (src-tauri/src/updates.rs). */
export type UpdateInfo = {
  current: string;
  latest: string;
  available: boolean;
  /** False for dev builds, loose copies and macOS: those get a link to the release page. */
  canInstall: boolean;
  releasePage: string;
};

/** How often a running app looks again; it also looks once at start. */
export const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;

/** What the top bar offers, or null when there is nothing newer (or the check failed). */
export function updateOffer(info: UpdateInfo | null): { label: string; title: string } | null {
  if (!info?.available) return null;
  return {
    label: info.canInstall ? "⬆ Update now" : "⬆ Get update",
    title: `UltraVision ${info.latest} is out. You have ${info.current}.`,
  };
}
