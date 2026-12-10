import { useState } from "react";
import { Info, X } from "lucide-react";

export default function PlatformIndependenceNotice({ userId }) {
  const storageKey = `podpilot:independence-notice:v2:${userId || "guest"}`;
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(storageKey) === "dismissed"; }
    catch { return false; }
  });
  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(storageKey, "dismissed"); }
    catch { /* Still dismiss for this visit when storage is unavailable. */ }
  }
  if (dismissed) return null;
  return <aside className="pp-independence-notice" aria-label="Platform independence notice">
    <span className="pp-independence-mark" aria-hidden="true"><Info size={19} /></span>
    <div>
      <strong>PodPilot is independently operated</strong>
      <p>PodPilot has no affiliation with any marketplace or upload tool, including Redbubble, TeePublic, and MerchGhost. Marketplace names identify where PodPilot supports uploads.</p>
    </div>
    <button type="button" className="pp-independence-dismiss" onClick={dismiss} aria-label="Dismiss platform independence notice" title="Dismiss notice"><X size={17} aria-hidden="true" /></button>
  </aside>;
}
