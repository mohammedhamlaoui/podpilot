import { useState } from "react";
import AccountPlaceholder from "./AccountPlaceholder";
import { useAuth } from "../auth/AuthContext";
import { LogoMark, LandingButton, UserMenu } from "./LandingPage";
import ThemeToggle from "./ThemeToggle";

const authHref = "/dashboard";

export default function PublicHeader({ theme, setTheme, guestCtaLabel = "Get Started Now", activePath }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const auth = useAuth();
  const isAuthenticated = Boolean(auth?.user);
  const customerEmail = auth?.user?.email || "";
  const signOut = auth?.signOut;
  const pathname = activePath || (typeof window !== "undefined" ? window.location.pathname : "");

  const publicNavItems = [
    { label: "How It Works", href: "/#how-it-works" },
    { label: "Listing Doctor", href: "/listing-doctor" },
    { label: "Pricing", href: "/pricing" },
    { label: "Blog", href: "/blog" },
    { label: "Contact", href: "/contact" },
    { label: "Affiliate", href: "/affiliate-program" },
  ];

  function closeMobileMenu() {
    setMobileOpen(false);
  }

  return (
    <header className="landing-nav" style={{ position: "sticky", top: 0, zIndex: 100, backdropFilter: "blur(12px)" }}>
      <div className="landing-container landing-nav-inner">
        <LogoMark />
        <ThemeToggle theme={theme} setTheme={setTheme} className="mobile-theme" />

        <nav className={`landing-nav-links${mobileOpen ? " is-open" : ""}`} aria-label="Public navigation">
          {publicNavItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={pathname === item.href ? "is-active" : undefined}
              onClick={closeMobileMenu}
            >
              {item.label}
            </a>
          ))}
          <ThemeToggle theme={theme} setTheme={setTheme} className="landing-theme-toggle" />
          {auth.loading ? <AccountPlaceholder /> : isAuthenticated ? (
            <UserMenu email={customerEmail} onSignOut={signOut} />
          ) : (
            <>
              <a href={authHref} onClick={closeMobileMenu}>Login</a>
              <LandingButton href={["View plans", "Get Started Now"].includes(guestCtaLabel) ? "/signup" : "/pricing"} giftIcon>{guestCtaLabel === "View plans" ? "Get Started Now" : guestCtaLabel}</LandingButton>
            </>
          )}
        </nav>

        <button
          type="button"
          className="landing-menu-btn"
          aria-label="Toggle navigation"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((current) => !current)}
        >
          <span />
          <span />
          <span />
        </button>
      </div>
    </header>
  );
}
