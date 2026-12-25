import { useEffect, useState } from "react";
import { api } from "./api";
import { BoardDialog } from "./BoardDialogs";
import { UPDATE_CHECK_MS, updateOffer, type UpdateInfo } from "./updateCheck";

/** Top bar button that appears only when a newer release is out. */
export function UpdateButton() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    // Being offline is normal, so a failed check keeps the last answer and says nothing.
    const check = () => { api.checkForUpdate().then(i => { if (live) setInfo(i); }).catch(() => {}); };
    check();
    const timer = window.setInterval(check, UPDATE_CHECK_MS);
    return () => { live = false; window.clearInterval(timer); };
  }, []);

  const offer = updateOffer(info);
  if (!info || !offer) return null;

  const openReleasePage = () => { void api.openExternalUrl(info.releasePage).catch(() => {}); };
  const install = async () => {
    setBusy(true);
    setError("");
    try {
      await api.installUpdate(); // The app restarts when this succeeds.
    } catch (e: any) {
      setError(String(e?.message || e));
      setBusy(false);
    }
  };
  const cancel = () => { if (!busy) { setAsking(false); setError(""); } };

  return (
    <>
      <button type="button" className="primary" title={offer.title} onClick={() => (info.canInstall ? setAsking(true) : openReleasePage())}>{offer.label}</button>
      {asking && (
        <BoardDialog label={`Update to UltraVision ${info.latest}?`} onCancel={cancel}>
          <p>UltraVision installs the update and then restarts. Your terminals keep running. Save any text you are still writing first.</p>
          <p className="muted">You have {info.current}. An antivirus scan can make this take a minute or two; if UltraVision does not open again by itself, open it from its shortcut.</p>
          {error && <p className="update-error" role="alert">The update failed: {error}</p>}
          <div className="board-dialog-actions">
            <button className="ghost" onClick={openReleasePage}>What's new</button>
            <button className="ghost" disabled={busy} onClick={cancel}>Not now</button>
            <button className="primary" autoFocus disabled={busy} onClick={install}>{busy ? "Updating…" : "Update now"}</button>
          </div>
        </BoardDialog>
      )}
    </>
  );
}
