import { validateAffiliateCode } from "../api/client";
import { readSelection, checkoutPath, rememberSignup, rememberGoogle, selectionLabel } from "../lib/checkoutReturn";
import { recordDoctorSignup } from "../lib/doctorEvents";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import {
  AUTH_MESSAGES,
  getAuthErrorMessage,
  getResetErrorMessage,
  isEmailNotConfirmedError
} from "../lib/supabaseClient";
import googleLogo from "../assets/google-g.svg";
import podpilotLogo from "../assets/podpilot-logo.svg";
import Icon from "./Icon";
import { ArrowRight, MailOpen } from "lucide-react";
import "../auth-refresh.css";
import GuestChallenge from "./GuestChallenge";
import { API_BASE_URL, checkEmail } from "../api/client";

/* ── Custom brand icons (user SVGs, grey via currentColor) ─────────────── */
function EmailIcon({ className }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20" height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
    </svg>
  );
}

function LockIcon({ className }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="20" height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}


function makeToastId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function ButtonSpinner() {
  return <span className="auth-spinner" aria-hidden="true" />;
}

export default function LoginPage() {
  const {
    isConfigured,
    signInWithGoogle,
    signInWithPassword,
    signUpWithPassword,
    resendConfirmationEmail,
    sendPasswordReset
  } = useAuth();
  const selection = typeof window !== "undefined" ? readSelection() : null;
  const [mode, setMode] = useState(() => (
    window.location.pathname === "/signup" ? "signup" : "signin"
  )); // "signin" | "signup" | "forgot"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [offers, setOffers] = useState(false);
  const [partner, setPartner] = useState(null);
  const [confirmPartner, setConfirmPartner] = useState(false);
  const [refCode] = useState(() => new URLSearchParams(window.location.search).get("ref"));
  useEffect(() => {
    if (!refCode || !/^[A-Z0-9]{8,24}$/i.test(refCode)) return;
    validateAffiliateCode(refCode).then(result => {
      if (result?.partner_label && result.attribution_token) setPartner(result);
    }).catch(() => {});
  }, [refCode]);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [showSignInInstead, setShowSignInInstead] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [toasts, setToasts] = useState([]);

  const isSignUp = mode === "signup";
  const isForgot = mode === "forgot";
  const formDisabled = !isConfigured || isSubmitting || googleLoading || resendLoading;

  const [token, setToken] = useState("");
  const [attempt, resetChallenge] = useState(0);
  const [challengeError, setChallengeError] = useState("");
  const protectedForm = import.meta.env.PROD || Boolean(import.meta.env.VITE_TURNSTILE_SITE_KEY);
  const waiting = protectedForm && !token;
  const widget = protectedForm && <div>
    <GuestChallenge key={mode + attempt} action={"auth_" + mode} onToken={setToken}/>
    {challengeError && <p role="alert">{challengeError}</p>}
  </div>;

  async function verifyChallenge() {
    if (!protectedForm) return true;
    if (!token) return false;
    setChallengeError("");
    try {
      const response = await fetch(API_BASE_URL + "/api/auth/challenge/" + mode, {
        method: "POST", headers: { "X-Turnstile-Token": token },
        signal: AbortSignal.timeout(18000),
      });
      if (response.ok && (await response.json()).verified === true) return true;
      setChallengeError(response.status === 429 ? "Too many attempts. Please wait a minute." : "Please repeat the security check.");
    } catch {
      setChallengeError("Unable to verify your request. Please try again.");
    } finally {
      setToken("");
      resetChallenge(n => n + 1);
    }
    return false;
  }

  const heading = useMemo(
    () => (isSignUp ? "Create your workspace" : "Welcome back"),
    [isSignUp]
  );

  const subheading = useMemo(
    () =>
      isSignUp
        ? "Create an account to save designs, imports, and upload queues."
        : "Sign in to your PodPilot workspace.",
    [isSignUp]
  );

  useEffect(() => {
    const rawToast = localStorage.getItem("rb-auth-toast");
    if (!rawToast) return;

    try {
      const parsedToast = JSON.parse(rawToast);
      pushToast(parsedToast.type || "success", parsedToast.message || AUTH_MESSAGES.logoutSuccess);
    } catch {
      pushToast("success", AUTH_MESSAGES.logoutSuccess);
    }

    localStorage.removeItem("rb-auth-toast");
  }, []);

  function removeToast(toastId) {
    setToasts((currentToasts) => currentToasts.filter((toast) => toast.id !== toastId));
  }

  function pushToast(type, message) {
    const id = makeToastId();
    setToasts((currentToasts) => [...currentToasts, { id, type, message }]);
    window.setTimeout(() => removeToast(id), 5600);
  }

  function resetMessages() {
    setError("");
    setSuccess("");
    setNeedsConfirmation(false);
    setShowSignInInstead(false);
  }

  function switchMode(nextMode) {
    setChallengeError("");
    setToken("");
    if (window.history.state?.waitingForConfirmation) {
      window.history.replaceState(null, "", window.location.href);
    }
    setMode(nextMode);
    resetMessages();
    setPassword("");
    setConfirmPassword("");
    setAgreeTerms(false);
    setConfirmPartner(false);
    setOffers(false);
    setForgotSent(false);
    if (nextMode === "signup" && window.location.pathname !== "/signup") {
      window.history.pushState(null, "", checkoutPath("/signup", selection));
    } else if (nextMode === "signin" && window.location.pathname !== "/login") {
      window.history.pushState(null, "", checkoutPath("/login", selection));
    }
  }

  async function handleGoogleLogin() {
    resetMessages();
    setGoogleLoading(true);

    try {
      if (isSignUp && confirmPartner && partner) sessionStorage.setItem("pp:explicit-ref", partner.attribution_token);
      else sessionStorage.removeItem("pp:explicit-ref");
      rememberGoogle(selection);
      await signInWithGoogle();
    } catch (nextError) {
      sessionStorage.removeItem("pp:explicit-ref");
      rememberGoogle(null);
      const message = getAuthErrorMessage(nextError, AUTH_MESSAGES.googleError);
      setError(message);
      pushToast("error", message);
      setGoogleLoading(false);
    }
  }

  async function handleEmailSubmit(event) {
    event.preventDefault();
    resetMessages();

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setError(AUTH_MESSAGES.missingFields);
      pushToast("error", AUTH_MESSAGES.missingFields);
      return;
    }

    if (password.length < 8) {
      setError(AUTH_MESSAGES.passwordTooShort);
      pushToast("error", AUTH_MESSAGES.passwordTooShort);
      return;
    }

    if (isSignUp && password !== confirmPassword) {
      setError(AUTH_MESSAGES.passwordMismatch);
      pushToast("error", AUTH_MESSAGES.passwordMismatch);
      return;
    }

    if (isSignUp && !agreeTerms) {
      const msg = "You must agree to the Terms of Service and Privacy Policy to register.";
      setError(msg);
      pushToast("error", msg);
      return;
    }

    setIsSubmitting(true);

    try {
      if (!await verifyChallenge()) return;
      if (isSignUp) {
        // Query backend to check if email is valid and allowed
        let checkResult;
        try {
          checkResult = await checkEmail(cleanEmail);
        } catch (checkErr) {
          console.error("Email verification API error:", {
            status: checkErr?.response?.status || "unknown",
            message: checkErr?.message || "unknown",
          });
          const fallbackMsg = "Could not verify this email. Please try again.";
          setError(fallbackMsg);
          pushToast("error", fallbackMsg);
          setIsSubmitting(false);
          return;
        }

        const emailCheckAllowed = checkResult?.ok === true || checkResult?.allowed === true;
        if (!checkResult || emailCheckAllowed !== true) {
          const msg = checkResult?.message || "Temporary or invalid email addresses are not allowed.";
          setError(msg);
          pushToast("error", msg);
          setIsSubmitting(false);
          return;
        }

        const signup = await signUpWithPassword({ email: cleanEmail, password, offers, confirmedPartner: confirmPartner ? partner?.attribution_token : null });
        if (signup?.user?.identities?.length) recordDoctorSignup();
        if (!signup?.session) {
          rememberSignup(signup?.user?.id, selection);
          switchMode("signin");
          if (selection && signup?.user?.id) {
            // The email callback owns checkout when both tabs receive SIGNED_IN.
            window.history.replaceState({ waitingForConfirmation: true }, "", window.location.href);
          }
          setEmail(cleanEmail);
          setNeedsConfirmation(true);
        }
      } else {
        await signInWithPassword({ email: cleanEmail, password });
        if (!selection) localStorage.setItem(
          "rb-dashboard-toast",
          JSON.stringify({ type: "success", message: AUTH_MESSAGES.loginSuccess })
        );
      }
    } catch (nextError) {
      const message = getAuthErrorMessage(nextError, isSignUp ? "Signup failed." : "Email login failed.");
      if (isEmailNotConfirmedError(nextError)) {
        setPassword("");
        setNeedsConfirmation(true);
        return;
      }
      setError(message);
      pushToast("error", message);
    } finally {
      setIsSubmitting(false);
    }
  }

  // ── Forgot password state ────────────────────────────────────────────────
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotError, setForgotError] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);

  async function handleForgotSubmit(event) {
    event.preventDefault();
    setForgotError("");

    const cleanEmail = forgotEmail.trim();

    if (!cleanEmail) {
      setForgotError(AUTH_MESSAGES.resetMissingEmail);
      return;
    }

    // Basic RFC-5321 email format check
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setForgotError(AUTH_MESSAGES.resetInvalidEmail);
      return;
    }

    setForgotLoading(true);

    try {
      if (!await verifyChallenge()) return;
      await sendPasswordReset({ email: cleanEmail });
      setForgotSent(true);
    } catch (nextError) {
      // Always show the safe generic message — never reveal if email exists
      setForgotError(getResetErrorMessage(nextError));
    } finally {
      setForgotLoading(false);
    }
  }

  async function handleResendConfirmation() {
    const cleanEmail = email.trim();

    if (!cleanEmail) {
      const message = "Enter your email first.";
      setError(message);
      pushToast("error", message);
      return;
    }

    setError("");
    setSuccess("");
    setResendLoading(true);

    try {
      if (!await verifyChallenge()) return;
      await resendConfirmationEmail({ email: cleanEmail });
      setSuccess(AUTH_MESSAGES.resendSuccess);

    } catch (nextError) {
      const message = getAuthErrorMessage(nextError, "Could not resend confirmation email.");
      setError(message);
      pushToast("error", message);
    } finally {
      setResendLoading(false);
    }
  }

  return (
    <main className="login-page auth-shell auth-refresh">
      <div className="auth-backdrop" aria-hidden="true" />

      <div className="auth-toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`auth-toast auth-toast-${toast.type}`}>
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              aria-label="Dismiss notification"
            >
              <Icon name="x" />
            </button>
          </div>
        ))}
      </div>

      <a href="/" className="auth-back-home">
        <Icon name="arrowLeft" />
        <span>Back to home</span>
      </a>

      <div className="auth-layout">
      <div className="auth-card-wrap">

        <section
          className="login-card auth-card"
          aria-label={needsConfirmation ? "Confirm your email" : isForgot ? "Reset password" : isSignUp ? "Create account" : "Sign in"}
        >
        <a className="auth-brand auth-wordmark" href="/"><img src={podpilotLogo} alt="" /><span>PodPilot</span></a>

        {/* ── Forgot password panel ──────────────────────────────────────── */}
        {needsConfirmation ? (
          <div className="auth-confirm">
            <div className="confirm-symbol"><MailOpen size={30} aria-hidden="true" /></div>
            <h1>Check your inbox</h1>
            <p>Open the confirmation link we sent to<br /><strong>{email.trim()}</strong></p>
            {selection && <p>{selectionLabel(selection)} · Continue to checkout after confirmation.</p>}
            <p>Can’t find it? Check your spam folder or request a new link.</p>
            {widget}
            {error && <div role="alert" className="login-alert login-alert-error">{error}</div>}
            {success && <div role="status" className="login-alert login-alert-success">{success}</div>}
            <button type="button" className="auth-submit" onClick={handleResendConfirmation}
              disabled={formDisabled || waiting || !email.trim()}>
              {resendLoading ? "Sending…" : "Resend confirmation email"}
            </button>
            <div className="confirm-links">
              <button type="button" disabled={resendLoading} onClick={() => switchMode("signup")}>Edit email</button>
              <button type="button" disabled={resendLoading} onClick={() => switchMode("signin")}>Back to sign in</button>
            </div>
          </div>
        ) : isForgot ? (
          <>
            <div className="auth-copy">
              <h2>Reset your password</h2>
              <p>Enter your email and we&rsquo;ll send you a password reset link.</p>
            </div>

            {forgotSent ? (
              /* Success state */
              <div className="auth-reset-success">
                <div className="auth-reset-icon" aria-hidden="true">
                  <EmailIcon />
                </div>
                <p className="auth-reset-message">{AUTH_MESSAGES.resetEmailSent}</p>
                <button
                  type="button"
                  className="auth-submit"
                  onClick={() => switchMode("signin")}
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              /* Idle / send state */
              <form className="auth-form" onSubmit={handleForgotSubmit} noValidate>
                <label className="auth-field">
                  <span>Email address</span>
                  <div className="auth-input-wrap">
                    <EmailIcon className="auth-input-icon" />
                    <input
                      className="auth-input"
                      type="email"
                      autoComplete="email"
                      value={forgotEmail}
                      onChange={(event) => setForgotEmail(event.target.value)}
                      placeholder="you@email.com"
                      disabled={forgotLoading}
                    />
                  </div>
                </label>

                {widget}
                {forgotError && (
                  <div className="login-alert login-alert-error" role="alert">
                    {forgotError}
                  </div>
                )}

                <button
                  type="submit"
                  className="auth-submit"
                  disabled={forgotLoading || !isConfigured || waiting}
                >
                  {forgotLoading && <ButtonSpinner />}
                  {forgotLoading ? "Sending..." : "Send reset link"}
                </button>
              </form>
            )}

            <p className="auth-switch">
              <button type="button" onClick={() => switchMode("signin")}>
                ← Back to sign in
              </button>
            </p>
          </>
        ) : (
          /* ── Normal signin / signup ────────────────────────────────────── */
          <>
            <div className="auth-copy">
              <h2>{heading}</h2>
              <p>{selection ? `${selectionLabel(selection)} · ${isSignUp ? "Create your account" : "Sign in"} to continue to checkout.` : subheading}</p>
            </div>

            <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                className={`auth-tab ${!isSignUp ? "is-active" : ""}`}
                role="tab"
                aria-selected={!isSignUp}
                onClick={() => switchMode("signin")}
                disabled={formDisabled}
              >
                Sign in
              </button>
              <button
                type="button"
                className={`auth-tab ${isSignUp ? "is-active" : ""}`}
                role="tab"
                aria-selected={isSignUp}
                onClick={() => switchMode("signup")}
                disabled={formDisabled}
              >
                Sign up
              </button>
            </div>

            <form className="auth-form" onSubmit={handleEmailSubmit}>
              <label className="auth-field">
                <span>Email</span>
                <div className="auth-input-wrap">
                  <EmailIcon className="auth-input-icon" />
                  <input
                    className="auth-input"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@email.com"
                    disabled={formDisabled}
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Password</span>
                <div className="auth-input-wrap">
                  <LockIcon className="auth-input-icon" />
                  <input
                    className="auth-input"
                    type={showPassword ? "text" : "password"}
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    disabled={formDisabled}
                  />
                  <button
                    type="button"
                    className="auth-password-toggle"
                    onClick={() => setShowPassword((currentValue) => !currentValue)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    disabled={formDisabled}
                  >
                    <Icon name={showPassword ? "eyeOff" : "eye"} />
                  </button>
                </div>
              </label>

              {isSignUp && (
                <label className="auth-field">
                  <span>Confirm Password</span>
                  <div className="auth-input-wrap">
                    <LockIcon className="auth-input-icon" />
                    <input
                      className="auth-input"
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      placeholder="Repeat your password"
                      disabled={formDisabled}
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      onClick={() => setShowConfirmPassword((currentValue) => !currentValue)}
                      aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                      disabled={formDisabled}
                    >
                      <Icon name={showConfirmPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>
                </label>
              )}

              {isSignUp && partner && (
                <div className="auth-row auth-terms-checkbox-row">
                  <label className="auth-check">
                    <input type="checkbox" checked={confirmPartner} disabled={formDisabled}
                      onChange={event => setConfirmPartner(event.target.checked)} />
                    <span><strong>Referred by {partner.partner_label}</strong> (optional)<br />
                      Credit this partner for my signup and purchases, even without marketing cookies.</span>
                  </label>
                </div>
              )}
              {isSignUp && (
                <div className="auth-row auth-terms-checkbox-row">
                  <label className="auth-check">
                    <input
                      type="checkbox"
                      checked={agreeTerms}
                      onChange={(event) => setAgreeTerms(event.target.checked)}
                      disabled={formDisabled}
                    />
                    <span>
                      I agree to the <a href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> and <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
                    </span>
                  </label>
                </div>
              )}

              {isSignUp && (
                <div className="auth-row auth-terms-checkbox-row">
                  <label className="auth-check">
                    <input type="checkbox" checked={offers} disabled={formDisabled}
                      onChange={event => setOffers(event.target.checked)} />
                    <span>Email me PodPilot offers and product news (optional). Unsubscribe anytime in Profile.</span>
                  </label>
                </div>
              )}

              {!isSignUp && (
                <div className="auth-row">
                  <label className="auth-check">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) => setRememberMe(event.target.checked)}
                      disabled={formDisabled}
                    />
                    <span>Remember me</span>
                  </label>
                  <button
                    type="button"
                    className="auth-forgot-link"
                    onClick={() => switchMode("forgot")}
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {!isConfigured && (
                <div className="login-alert">
                  <strong>Supabase is not configured yet.</strong>
                  <span>
                    Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> inside{" "}
                    <code>frontend/.env</code>.
                  </span>
                </div>
              )}

              {error && <div className="login-alert login-alert-error">{error}</div>}
              {success && <div className="login-alert login-alert-success">{success}</div>}

              {widget}
              {showSignInInstead && (
                <div className="auth-confirmation-tools">
                  <span className="auth-help">Want to access your existing account?</span>
                  <button
                    type="button"
                    className="auth-resend"
                    onClick={() => switchMode("signin")}
                    disabled={formDisabled}
                  >
                    Sign in instead
                  </button>
                </div>
              )}

              <button type="submit" className="auth-submit" disabled={formDisabled || waiting}>
                {isSubmitting && <ButtonSpinner />}
                {isSubmitting ? "Please wait..." : isSignUp ? "Create Account" : selection ? "Continue to checkout" : "Enter Dashboard"}
                {!isSubmitting && <ArrowRight size={17} aria-hidden="true" />}
              </button>
            </form>

            <div className="auth-divider">
              <span>or continue with</span>
            </div>

            <button
              type="button"
              className="google-login-button auth-google"
              onClick={handleGoogleLogin}
              disabled={formDisabled}
            >
              {googleLoading ? (
                <ButtonSpinner />
              ) : (
                <img className="google-logo-img" src={googleLogo} alt="" />
              )}
              {googleLoading ? "Opening Google..." : "Continue with Google"}
            </button>


          </>
        )}

        </section>
      </div>
      </div>
    </main>
  );
}
