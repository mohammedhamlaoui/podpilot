import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";

export default function NotFoundPage({ theme, setTheme }) {
  return (
    <div className="landing-page">
      <PublicHeader theme={theme} setTheme={setTheme} />
      <main className="blog-main">
        <section className="blog-hero">
          <span className="blog-badge">404</span>
          <h1>Page not found</h1>
          <p>This link may be outdated. Use the navigation above or visit our <a href="/help-center">Help Center</a>.</p>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
