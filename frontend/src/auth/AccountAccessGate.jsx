import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { whoami } from "../api/client";
import "./account-access.css";

export function isAccountRestricted(error) {
  return error?.response?.status === 403 &&
    error.response.data?.detail === "This account is currently restricted.";
}

export default function AccountAccessGate({ children }) {
  const { user, session, signOut } = useAuth();
  const [result, setResult] = useState(null);
  const [signOutError, setSignOutError] = useState(false);
  const userId = user?.id;
  const token = session?.access_token;

  useEffect(() => {
    if (!userId || !token) {
      setResult(null);
      return;
    }
    let running = false;
    const controller = new AbortController();
    const check = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        const identity = await whoami({ signal: controller.signal, timeout: 8000 });
        if (!controller.signal.aborted && identity.user_id === userId) {
          setResult({ userId, state: "active" });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isAccountRestricted(error)) {
          setResult({ userId, state: "suspended" });
        } else {
          setResult(previous => previous?.userId === userId && previous.state !== "error"
            ? previous : { userId, state: "error" });
        }
      } finally {
        running = false;
      }
    };
    void check();
    const timer = window.setInterval(check, 10000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [userId, token]);

  if (!userId || !token) return children;
  const state = result?.userId === userId ? result.state : "checking";
  if (state === "active") return children;
  if (state === "checking") return <main className="account-access" role="status">Checking account access…</main>;

  return (
    <main className="account-access">
      <section className="account-access-card" aria-labelledby="account-access-title">
        <img src="/brand/podpilot-logo.svg" width="48" height="48" alt="PodPilot" />
        <h1 id="account-access-title">{state === "suspended" ? "Account suspended" : "Unable to check account access"}</h1>
        <p>{state === "suspended"
          ? "Your PodPilot workspace is paused. Contact support if you have questions about this suspension."
          : "We’ll check again automatically. You can also refresh this page."}</p>
        <div className="account-access-actions">
          <a href="mailto:support@podpilot.space">Contact support</a>
          <button type="button" onClick={async () => {
            try {
              await signOut();
            } catch {
              setSignOutError(true);
            }
          }}>Sign out</button>
        </div>
        {signOutError && <p role="alert">Couldn’t sign out. Please try again.</p>}
      </section>
    </main>
  );
}
