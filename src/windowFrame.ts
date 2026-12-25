/** On Windows the app draws its own title bar (TitleBar.tsx) and main.rs removes the native one. */
export const DRAWS_OWN_FRAME = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window && navigator.userAgent.includes("Windows");
