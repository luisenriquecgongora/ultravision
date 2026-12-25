import { useEffect, useState, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { APP_MENUS } from "./appMenu";
import { APP_MODES, modeCopy, type AppMode } from "./appMode";
import { BrandLogo } from "./BrandLogo";
import { TopbarMenu } from "./TopbarMenu";
import { DRAWS_OWN_FRAME } from "./windowFrame";

function WindowButtons() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const win = getCurrentWindow();
    let live = true;
    let unlisten: (() => void) | undefined;
    const read = () => { win.isMaximized().then(m => { if (live) setMaximized(m); }).catch(() => {}); };
    read();
    win.onResized(read).then(u => { if (live) unlisten = u; else u(); }).catch(() => {});
    return () => { live = false; unlisten?.(); };
  }, []);
  const act = (what: "minimize" | "toggleMaximize" | "close") => { void getCurrentWindow()[what]().catch(() => {}); };
  return (
    <div className="window-buttons">
      <button type="button" title="Minimize" aria-label="Minimize" onClick={() => act("minimize")}><svg viewBox="0 0 10 10"><path d="M0 5h10" /></svg></button>
      <button type="button" title={maximized ? "Restore" : "Maximize"} aria-label={maximized ? "Restore" : "Maximize"} onClick={() => act("toggleMaximize")}>
        <svg viewBox="0 0 10 10">{maximized ? <path d="M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2" /> : <path d="M.5.5h9v9h-9z" />}</svg>
      </button>
      <button type="button" className="close" title="Close" aria-label="Close" onClick={() => act("close")}><svg viewBox="0 0 10 10"><path d="M0 0l10 10M10 0L0 10" /></svg></button>
    </div>
  );
}

/** Menus and mode on the left, search in the middle, workspace views (children) on the right. Empty space drags the window. */
export function TitleBar({ mode, onMode, query, onQuery, onMenu, children }: {
  mode: AppMode;
  onMode: (mode: AppMode) => void;
  query: string;
  onQuery: (query: string) => void;
  onMenu: (action: string) => void;
  children: ReactNode;
}) {
  return (
    <header className={`titlebar ${DRAWS_OWN_FRAME ? "own-frame" : ""}`} data-tauri-drag-region onClick={e => e.stopPropagation()}>
      <div className="titlebar-side" data-tauri-drag-region>
        <span className="titlebar-logo" title={`UltraVision ${modeCopy(mode).subtitle}`}><BrandLogo size={20} /></span>
        {DRAWS_OWN_FRAME && APP_MENUS.map(menu => (
          <TopbarMenu key={menu.label} label={menu.label} plain closeOnPick>
            {menu.items.map((item, i) => item === "separator"
              ? <hr key={i} />
              : <button key={item.action} type="button" className="ghost" onClick={() => onMenu(item.action)}>{item.label}</button>)}
          </TopbarMenu>
        ))}
        <TopbarMenu label={APP_MODES.find(m => m.key === mode)?.label ?? mode} title="How much of UltraVision to show" closeOnPick>
          {APP_MODES.map(m => (
            <button key={m.key} type="button" className={`ghost mode-option ${m.key === mode ? "highlighted" : ""}`} aria-pressed={m.key === mode} onClick={() => onMode(m.key)}>
              <b>{m.label}</b><small>{m.hint}</small>
            </button>
          ))}
        </TopbarMenu>
      </div>
      <input className="titlebar-search" type="search" aria-label="Search" placeholder={modeCopy(mode).searchPlaceholder} value={query} onChange={e => onQuery(e.target.value)} />
      <div className="titlebar-side end" data-tauri-drag-region>
        {children}
        {DRAWS_OWN_FRAME && <WindowButtons />}
      </div>
    </header>
  );
}
