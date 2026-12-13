import { SiteTheme } from "./ThemeToggle";
import { useContext, useEffect, useRef, useState } from "react";

const sitekey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
let ready;

function loadWidget() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!ready) ready = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => { script.remove(); ready = undefined; reject(new Error()); };
    document.head.appendChild(script);
  });
  return ready;
}

export default function GuestChallenge({ onToken, action = "listing_doctor" }) {
  const { theme } = useContext(SiteTheme);
  const target = useRef(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!sitekey) return;
    let active = true;
    let widget;
    const invalidate = () => {
      if (active) { onToken(""); setFailed(true); }
    };
    const timeout = setTimeout(invalidate, 30000);
    loadWidget().then(api => {
      if (!active) return;
      clearTimeout(timeout);
      widget = api.render(target.current, {
        sitekey, action, theme, "response-field": false, size: "flexible", retry: "never",
        callback: token => { if (active) { setFailed(false); onToken(token); } },
        "expired-callback": invalidate, "error-callback": invalidate,
        "timeout-callback": invalidate,
      });
    }).catch(invalidate);
    return () => {
      active = false;
      onToken("");
      clearTimeout(timeout);
      if (widget !== undefined) window.turnstile?.remove(widget);
    };
  }, [attempt, onToken, action, theme]);
  if (!sitekey && action.startsWith("auth_")) return <p role="alert">Security verification is unavailable. Please try again later.</p>;
  if (!sitekey && action === "contact") return <p role="status">Verification unavailable. Please email support@podpilot.space.</p>;
  if (!sitekey) return <p role="status">Guest checks are unavailable. <a href="/login">Sign in</a> or try later.</p>;
  return <div>
    <div ref={target}/>
    {failed && <p role="status">Verification incomplete. <button type="button" onClick={() => {
      setFailed(false); retry(n => n + 1);
    }}>Retry security check</button></p>}
  </div>;
}
