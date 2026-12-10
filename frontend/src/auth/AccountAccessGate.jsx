import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { whoami } from "../api/client";
import WorkspaceLoading from "../components/WorkspaceLoading";
import "./account-access.css";

export function isAccountRestricted(error) {
  return error?.response?.status === 403 &&
    error.response.data?.detail === "This account is currently restricted.";
}

export default function AccountAccessGate({ children }) {
  const { user, session, signOut } = useAuth();
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [signOutError, setSignOutError] = useState(false);
  const userId = user?.id;
  const token = session?.access_token;

  useEffect(() => {
    if (!userId || !token) {
      setResult(null);
      return;
    }
    let running = false;
    let failures = 0;
    let retryTimer;
    const controller = new AbortController();
    const check = async () => {
      if (running || document.hidden) return;
      window.clearTimeout(retryTimer);
      running = true;
      try {
        const identity = await whoami({
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
          timeout: 8000,
        });
        if (controller.signal.aborted) return;
        if (identity?.user_id !== userId) {
          setResult({ userId, state: "error" });
          return;
        }
        failures = 0;
        setResult({ userId, state: "active" });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (isAccountRestricted(error)) {
          failures = 0;
          setResult({ userId, state: "suspended" });
        } else if ((!error.response || error.response.status >= 500 || error.response.status === 429) && failures < 2) {
          retryTimer = window.setTimeout(check, 750 * 2 ** failures);
          failures += 1;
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
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.clearTimeout(retryTimer);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [userId, token, retry]);

  if (!userId || !token) return children;
  const state = result?.userId === userId ? result.state : "checking";
  if (state === "active") return children;
  if (state === "checking") {
    return /^\/(?:dashboard|redbubble|teepublic|queue|profile)(?:\/|$)/.test(window.location.pathname)
      ? <WorkspaceLoading />
      : children;
  }

  return (
    <main className="account-access">
      <section className="account-access-card" aria-labelledby="account-access-title">
        <img src="/brand/podpilot-logo.svg" width="48" height="48" alt="PodPilot" />
        <h1 id="account-access-title">{state === "suspended" ? "Account suspended" : "Unable to check account access"}</h1>
        <p>{state === "suspended"
          ? "Your PodPilot workspace is paused. Contact support if you have questions about this suspension."
          : "We’ll check again automatically. You can also refresh this page."}</p>
        <div className="account-access-actions">
          {state === "error" && <button type="button" onClick={() => {
            setResult(null);
            setRetry(value => value + 1);
          }}>Try again</button>}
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
