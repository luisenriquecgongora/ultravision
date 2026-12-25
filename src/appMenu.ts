/** Menus the Windows title bar draws itself. Other systems use the native menu with the same actions (src-tauri/src/main.rs). */
export type MenuItem = { action: string; label: string } | "separator";

export const APP_MENUS: { label: string; items: MenuItem[] }[] = [
  {
    label: "File",
    items: [
      { action: "new_project", label: "New Project..." },
      { action: "open_project_dialog", label: "Open/Switch Project..." },
      { action: "open_closed_board", label: "Open Closed Board..." },
      { action: "close_board", label: "Close Board" },
      "separator",
      { action: "rename_project", label: "Rename Project..." },
      { action: "project_paths", label: "Project Paths / Location..." },
      "separator",
      { action: "open_logs", label: "Open Logs Folder..." },
      { action: "reload", label: "Reload" },
      "separator",
      { action: "quit", label: "Quit" },
    ],
  },
  {
    label: "View",
    items: [
      { action: "view_inbox", label: "Inbox" },
      { action: "view_now", label: "Now" },
      { action: "view_epics", label: "Epics" },
      { action: "view_board", label: "Tasks (Board)" },
      { action: "view_list", label: "Tasks (List)" },
      { action: "view_graph", label: "Delivery (Graph)" },
      { action: "view_terminals", label: "Open Terminals (all boards)" },
      "separator",
      { action: "view_archive", label: "Archive" },
    ],
  },
  { label: "Task", items: [{ action: "new_task", label: "New Task" }, { action: "claim_next", label: "Claim Next Task" }] },
];
