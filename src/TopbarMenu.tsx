import { useEffect, useRef, useState, type ReactNode } from "react";

/** Header button that opens a small panel. A click outside or Escape closes it. */
export function TopbarMenu({ label, title, highlighted = false, closeOnPick = false, plain = false, children }: {
  label: string;
  title?: string;
  /** Something inside is switched on. */
  highlighted?: boolean;
  /** For lists of actions: picking one closes the panel. */
  closeOnPick?: boolean;
  /** A menu bar entry: no border and no arrow. */
  plain?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    // Capture: the page's own handlers stop some of these events from bubbling.
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div className="topbar-menu" ref={root}>
      <button ref={button} type="button" className={`ghost ${highlighted ? "highlighted" : ""} ${plain ? "plain" : ""}`} title={title} aria-expanded={open} onClick={() => setOpen(o => !o)}>{label}{plain ? "" : " ▾"}</button>
      {open && <div className="topbar-menu-panel" onClick={closeOnPick ? () => setOpen(false) : undefined}>{children}</div>}
    </div>
  );
}
