import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";

export default function PlatformIndependenceNotice({ userId }) {
  const key = `podpilot:independence-notice:v2:${userId || "guest"}`;
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(() => {
    try { return !localStorage.getItem(key); } catch { return true; }
  });

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function outside(event) {
      if (!trigger.current?.parentElement.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function toggle() {
    setOpen(!open);
    setUnread(false);
    try { localStorage.setItem(key, "read"); } catch { /* Session only */ }
  }

  return (
    <div className="pp-alerts" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" className="pp-header-btn" onClick={toggle}
        aria-expanded={open} aria-label={unread ? "Notifications, 1 unread" : "Notifications"}>
        <Bell size={19} aria-hidden="true" />
        {unread && <span className="pp-unread" />}
      </button>
      {open && (
        <aside aria-label="Notifications" className="pp-notifications">
          <div><strong>Notifications</strong>
            <button type="button" aria-label="Close notifications" onClick={close}><X size={16} /></button>
          </div>
          <strong>PodPilot is independently operated</strong>
          <p>PodPilot is not affiliated with Redbubble, TeePublic, MerchGhost or any other marketplace or upload tool. Marketplace names identify where PodPilot supports uploads.</p>
        </aside>
      )}
    </div>
  );
}
