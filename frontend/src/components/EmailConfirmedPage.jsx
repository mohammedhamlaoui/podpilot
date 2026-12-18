import { useEffect } from "react";
import { checkoutPath, signupSelection, clearSignup } from "../lib/checkoutReturn";
import { ArrowRight, CircleCheck, Link2Off, Mail, LoaderCircle } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import podpilotLogo from "../assets/podpilot-logo.svg";
import "../auth-refresh.css";

// Capture error flags before the auth client cleans up the callback URL.
const linkError = typeof window !== "undefined" &&
  [window.location.search, window.location.hash.slice(1)].some(part => {
    const params = new URLSearchParams(part);
    return params.has("error") || params.has("error_code") || params.has("error_description");
  });

export default function EmailConfirmedPage() {
  const { user, loading } = useAuth();
  const verified = Boolean(user?.email_confirmed_at);
  useEffect(() => {
    if (loading || linkError || !verified) return;
    const selection = signupSelection(user.id);
    if (!selection) return;
    clearSignup(user.id);
    window.location.replace(checkoutPath("/checkout", selection));
  }, [loading, verified, user?.id]);
  const name = user?.user_metadata?.display_name || user?.user_metadata?.full_name;
  const greeting = typeof name === "string" && name.trim() ? "Welcome, " + name.trim() + "!" : "Welcome to PodPilot!";
  const [Icon, title, copy] = loading
    ? [LoaderCircle, "Checking your email link…", "This should only take a moment."]
    : linkError
      ? [Link2Off, "This link didn’t work", "It may have expired or already been used. Try signing in. If your email still needs confirmation, you can request a new link."]
      : verified
        ? [CircleCheck, "Email confirmed", greeting + " Your workspace is ready."]
        : [Mail, "Sign in to continue", "We couldn’t verify your email in this browser. Sign in to check your account or request a new confirmation link."];

  return (
    <main className="login-page auth-shell auth-refresh">
      <div className="auth-layout">
        <section className="login-card auth-card auth-confirm" aria-live="polite">
          <a className="auth-brand auth-wordmark" href="/"><img src={podpilotLogo} alt="" />PodPilot</a>
          <div className="confirm-symbol"><Icon size={30} aria-hidden="true" /></div>
          <h1>{title}</h1>
          <p>{linkError && user && !loading ? "This link may have expired or already been used. You’re still signed in to your current account." : copy}</p>
          {!loading && (
            <a className="auth-submit" href={user ? "/dashboard" : linkError ? "/login" : "/login?confirmed=1"}>
              {user ? "Go to dashboard" : "Go to sign in"} <ArrowRight size={17} aria-hidden="true" />
            </a>
          )}
        </section>
      </div>
    </main>
  );
}
