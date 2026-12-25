/**
 * Files dropped on a terminal: each one is copied beside the database and its path is typed at the
 * prompt, without Enter. The webview gives a file's contents but not where it came from, hence the
 * copy. What happens with the path is up to the program in the terminal.
 */

/** Same limit as `terminal::MAX_DROP_BYTES`. */
export const MAX_DROP_BYTES = 50 * 1024 * 1024;

/** True when a drag carries files, not a ticket card, a tab or text. */
export function dragHasFiles(types: readonly string[] | undefined): boolean {
  return Array.from(types || []).includes("Files");
}

/** Paths as typed at a prompt: quoted only when needed, with a space after so the message can follow. */
export function droppedPathsText(paths: readonly string[]): string {
  return paths.map(p => (/^[\p{L}\p{N}_./\\:~-]+$/u.test(p) ? p : `"${p}"`) + " ").join("");
}

/** Why a dropped item cannot be used, or null when it can. */
export function dropProblem(name: string, size: number, isFolder: boolean): string | null {
  if (isFolder) return `${name} is a folder. Copy its path and paste it instead.`;
  if (size > MAX_DROP_BYTES) return `${name} is larger than ${MAX_DROP_BYTES / 1_048_576} MB. Copy its path and paste it instead.`;
  return null;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(";base64,")[1] || "");
    r.onerror = () => reject(new Error(`Could not read ${file.name}`));
    r.readAsDataURL(file);
  });
}

/**
 * Accepts file drops on `el`. `save` stores one file and returns its path, `insert` types text into
 * the terminal, `report` shows a problem ("" clears it). Returns the clean-up.
 */
export function acceptFileDrops(el: HTMLElement, { save, insert, report }: {
  save: (name: string, base64: string) => Promise<string>;
  insert: (text: string) => void;
  report: (message: string) => void;
}): () => void {
  let live = true;
  const mark = (on: boolean) => el.classList.toggle("drop-target", on);
  const over = (e: DragEvent) => {
    if (!e.dataTransfer || !dragHasFiles(e.dataTransfer.types)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    mark(true);
  };
  const leave = (e: DragEvent) => { if (!el.contains(e.relatedTarget as Node | null)) mark(false); };
  const drop = async (e: DragEvent) => {
    if (!e.dataTransfer || !dragHasFiles(e.dataTransfer.types)) return;
    e.preventDefault();
    e.stopPropagation();
    mark(false);
    // The drag's data is gone after the first await, so read all of it now.
    const items = Array.from(e.dataTransfer.items).filter(i => i.kind === "file")
      .map(i => ({ file: i.getAsFile(), isFolder: Boolean(i.webkitGetAsEntry?.()?.isDirectory) }));
    const paths: string[] = [], problems: string[] = [];
    for (const { file, isFolder } of items) {
      if (!file) continue;
      const problem = dropProblem(file.name, file.size, isFolder);
      if (problem) { problems.push(problem); continue; }
      try { paths.push(await save(file.name, await readBase64(file))); }
      catch (err: any) { problems.push(String(err?.message || err)); }
    }
    if (!live) return;
    report(problems.join(" "));
    if (paths.length) insert(droppedPathsText(paths));
  };
  el.addEventListener("dragover", over);
  el.addEventListener("dragleave", leave);
  el.addEventListener("drop", drop);
  return () => {
    live = false;
    mark(false);
    el.removeEventListener("dragover", over);
    el.removeEventListener("dragleave", leave);
    el.removeEventListener("drop", drop);
  };
}

/** A file dropped where nothing takes it would open in place of the app: refuse it. */
export function refuseStrayFileDrops(target: Window): void {
  for (const type of ["dragover", "drop"] as const) {
    target.addEventListener(type, e => {
      if (e.defaultPrevented || !e.dataTransfer || !dragHasFiles(e.dataTransfer.types)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "none";
    });
  }
}
