/** Split layouts of the Workbench: each tab group is a tree whose leaves are terminal ids. Pure; WorkbenchTerminal.tsx draws it. */

export const WORKBENCH_LAYOUT_KEY = "ultravision.workbench.layout";

/** "right" puts the panes side by side, "down" stacks them. */
export type SplitDirection = "right" | "down";
export type SplitNode = string | { dir: SplitDirection; ratio: number; first: SplitNode; second: SplitNode };

/** Fractions (0 to 1) of the Workbench body. */
export type Rect = { left: number; top: number; width: number; height: number };
/** The draggable border of a split. `path` leads to it ("" is the root, then 0 or 1 per level); `area` is what the split divides. */
export type Divider = { path: string; dir: SplitDirection; at: number; area: Rect };

const MIN_RATIO = 0.1;
const FULL: Rect = { left: 0, top: 0, width: 1, height: 1 };

export function clampRatio(ratio: number): number {
  return Number.isFinite(ratio) ? Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio)) : 0.5;
}

export function leaves(node: SplitNode): string[] {
  return typeof node === "string" ? [node] : [...leaves(node.first), ...leaves(node.second)];
}

/** Splits one pane in half; the new terminal goes right of it or below it. */
export function splitPane(node: SplitNode, id: string, newId: string, dir: SplitDirection): SplitNode {
  if (typeof node === "string") return node === id ? { dir, ratio: 0.5, first: node, second: newId } : node;
  return { ...node, first: splitPane(node.first, id, newId, dir), second: splitPane(node.second, id, newId, dir) };
}

/** Keeps the wanted panes; a split left with one side becomes that side. */
function keepPanes(node: SplitNode, wanted: (id: string) => boolean): SplitNode | null {
  if (typeof node === "string") return wanted(node) ? node : null;
  const first = keepPanes(node.first, wanted);
  const second = keepPanes(node.second, wanted);
  if (first === null || second === null) return first ?? second;
  return { ...node, first, second };
}

/** The groups for the terminals that exist: closed ones leave their split, unknown ones get a tab of their own. */
export function groupsFor(saved: SplitNode[], ids: string[]): SplitNode[] {
  const left = new Set(ids);
  const groups: SplitNode[] = [];
  for (const node of saved) {
    const kept = keepPanes(node, id => left.delete(id)); // delete: a terminal shows only once
    if (kept !== null) groups.push(kept);
  }
  return [...groups, ...left];
}

export function resizeSplit(node: SplitNode, path: string, ratio: number): SplitNode {
  if (typeof node === "string") return node;
  if (path === "") return { ...node, ratio: clampRatio(ratio) };
  const side = path[0] === "0" ? "first" : "second";
  return { ...node, [side]: resizeSplit(node[side], path.slice(1), ratio) };
}

export function layoutOf(node: SplitNode): { panes: Record<string, Rect>; dividers: Divider[] } {
  const panes: Record<string, Rect> = {};
  const dividers: Divider[] = [];
  const place = (n: SplitNode, area: Rect, path: string) => {
    if (typeof n === "string") { panes[n] = area; return; }
    const across = n.dir === "right";
    const size = (across ? area.width : area.height) * n.ratio;
    dividers.push({ path, dir: n.dir, at: (across ? area.left : area.top) + size, area });
    place(n.first, across ? { ...area, width: size } : { ...area, height: size }, path + "0");
    place(n.second, across
      ? { ...area, left: area.left + size, width: area.width - size }
      : { ...area, top: area.top + size, height: area.height - size }, path + "1");
  };
  place(node, FULL, "");
  return { panes, dividers };
}

/** The pane that takes over when `id` closes: its neighbour in the same group, else null. */
export function paneAfterClose(groups: SplitNode[], id: string): string | null {
  const ids = groups.map(leaves).find(g => g.includes(id)) ?? [];
  const i = ids.indexOf(id);
  return ids[i - 1] ?? ids[i + 1] ?? null;
}

function parseNode(raw: any): SplitNode | null {
  if (typeof raw === "string") return raw;
  if (!raw || typeof raw !== "object" || (raw.dir !== "right" && raw.dir !== "down")) return null;
  const first = parseNode(raw.first);
  const second = parseNode(raw.second);
  if (first === null || second === null) return first ?? second;
  return { dir: raw.dir, ratio: clampRatio(raw.ratio), first, second };
}

export function parseSavedLayout(raw: string | null | undefined): SplitNode[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.map(parseNode).filter((n): n is SplitNode => n !== null) : [];
  } catch {
    return [];
  }
}

/** VS Code's Split Terminal shortcut, Ctrl+Shift+5. By key position, because Shift+5 types different characters per layout. */
export function isSplitShortcut(e: { code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "Digit5";
}
