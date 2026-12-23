export type BoardPinSide = "left" | "right";
export type BoardPins = Record<string, BoardPinSide>;
export const BOARD_PINS_KEY = "ultravision.board-pins.v1";

export function loadBoardPins(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): BoardPins {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(BOARD_PINS_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, side]) => side === "left" || side === "right")) as BoardPins;
  } catch { return {}; }
}

export function setBoardPin(pins: BoardPins, id: string, side: BoardPinSide | null): BoardPins {
  const next = { ...pins };
  if (side) next[id] = side;
  else delete next[id];
  return next;
}

export function saveBoardPins(pins: BoardPins, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  storage?.setItem(BOARD_PINS_KEY, JSON.stringify(pins));
}

/** Group only the boards already allowed by visibility rules; preserve manual order within each group. */
export function groupBoardTabs<T extends { id: string }>(visible: readonly T[], pins: BoardPins): Record<"left" | "none" | "right", T[]> {
  const groups: Record<"left" | "none" | "right", T[]> = { left: [], none: [], right: [] };
  for (const board of visible) groups[pins[board.id] === "left" ? "left" : pins[board.id] === "right" ? "right" : "none"].push(board);
  return groups;
}
