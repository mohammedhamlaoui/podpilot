import { useEffect } from "react";
import { sendPodPilotExtensionMessage } from "../config";
import { getDeviceId } from "../lib/deviceSession";
import { supabase } from "../lib/supabaseClient";

const base = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export default function useLoginPresence(session) {
  const token = session?.access_token;
  useEffect(() => {
    if (!token || !supabase) return;
    const controller = new AbortController();
    let pending = false;
    let lastPing = 0;
    async function ping() {
      if (pending || controller.signal.aborted) return;
      pending = true;
      lastPing = Date.now();
      try {
        const headers = { Authorization: `Bearer ${token}` };
        try { headers["X-PodPilot-Device-Id"] = getDeviceId(); }
        catch { /* Login presence works without local storage. */ }
        const ext = await Promise.race([
          sendPodPilotExtensionMessage({ action: "get_status", marketplace: "redbubble" }).catch(() => null),
          new Promise(resolve => setTimeout(resolve, 1500)),
        ]);
        const res = await fetch(`${base}/api/device/presence?connected=${Boolean(ext?.ok)}`, {
          method: "POST", headers, signal: controller.signal,
        });
        if (res.status === 404) controller.abort();
        if (res.status === 401 && (await res.json()).detail === "login_session_revoked") {
          const { data } = await supabase.auth.getSession();
          if (!controller.signal.aborted && data.session?.access_token === token) {
            await supabase.auth.signOut({ scope: "local" });
          }
        }
      } catch { /* Retry at the next heartbeat without interrupting the workspace. */ }
      finally { pending = false; }
    }
    function resume() { if (!document.hidden && Date.now() - lastPing > 10000) void ping(); }
    void ping();
    const timer = window.setInterval(ping, 60000);
    document.addEventListener("visibilitychange", resume);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [token]);
}
