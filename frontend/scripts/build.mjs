import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build as viteBuild } from "vite";

const frontendRoot = path.resolve(import.meta.dirname, "..");
const distDir = path.join(frontendRoot, "dist");
const temporarySsrDir = path.join(frontendRoot, ".prerender-temp");
const ssrEntry = path.join(frontendRoot, "src", "prerender-entry.jsx");
const ssrBundle = path.join(temporarySsrDir, "prerender-entry.mjs");

function replaceRequired(html, pattern, replacement, label) {
  if (!pattern.test(html)) {
    throw new Error(`Could not find ${label} in the Vite HTML output.`);
  }
  return html.replace(pattern, replacement);
}

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

async function createPrerenderedHtml(routeModule, canonicalPath, template) {
  const hydrated = Boolean(routeModule.routeMetadata[canonicalPath]);
  const {
    canonicalUrl,
    schemaGraph,
    seoDescription,
    seoTitle,
    markup, jsonLd, ogImage, ogType,
  } = hydrated ? routeModule.routeMetadata[canonicalPath] : routeModule.snapshot(canonicalPath);

  const renderedApp = hydrated ? routeModule.render(canonicalPath) : markup;
  const routeSchema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://podpilot.space/#organization",
        name: "PodPilot",
        url: "https://podpilot.space/",
        logo: "https://podpilot.space/brand/podpilot-logo-full.png",
      },
      ...(schemaGraph || []),
    ],
  };
  const serializedSchema = JSON.stringify(jsonLd || routeSchema).replaceAll("<", "\\u003c");

  let html = template;
  html = replaceRequired(html, /<title>[\s\S]*?<\/title>/i, () => `<title>${escapeAttribute(seoTitle)}</title>`, "page title");
  html = replaceRequired(
    html,
    /<meta\b(?=[^>]*\bname=["']description["'])[^>]*>/i,
    `<meta name="description" content="${escapeAttribute(seoDescription)}" />`,
    "meta description",
  );
  html = replaceRequired(
    html,
    /<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i,
    `<link rel="canonical" href="${canonicalUrl}" />`,
    "canonical link",
  );
  html = replaceRequired(
    html,
    /<meta\b(?=[^>]*\bproperty=["']og:title["'])[^>]*>/i,
    `<meta property="og:title" content="${escapeAttribute(seoTitle)}" />`,
    "Open Graph title",
  );
  html = replaceRequired(
    html,
    /<meta\b(?=[^>]*\bproperty=["']og:description["'])[^>]*>/i,
    `<meta property="og:description" content="${escapeAttribute(seoDescription)}" />`,
    "Open Graph description",
  );
  html = replaceRequired(
    html,
    /<meta\b(?=[^>]*\bproperty=["']og:url["'])[^>]*>/i,
    `<meta property="og:url" content="${canonicalUrl}" />`,
    "Open Graph URL",
  );
  html = replaceRequired(
    html,
    /<meta\b(?=[^>]*\bname=["']twitter:title["'])[^>]*>/i,
    `<meta name="twitter:title" content="${escapeAttribute(seoTitle)}" />`,
    "Twitter title",
  );
  html = replaceRequired(
    html,
    /<meta\b(?=[^>]*\bname=["']twitter:description["'])[^>]*>/i,
    `<meta name="twitter:description" content="${escapeAttribute(seoDescription)}" />`,
    "Twitter description",
  );

  html = html.replace(/\s*<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, "\n");
  if (ogImage) {
    html = html.replace(/(<meta (?:property="og:image"|name="twitter:image") content=")[^"]*/g, (_, prefix) => prefix + escapeAttribute(ogImage));
  }
  if (ogType) html = html.replace(/(<meta property="og:type" content=")[^"]*/, (_, prefix) => prefix + escapeAttribute(ogType));
  html = replaceRequired(
    html,
    /<\/head>/i,
    `    <script id="seo-jsonld-dynamic" type="application/ld+json">${serializedSchema}</script>\n  </head>`,
    "closing head tag",
  );
  html = replaceRequired(
    html,
    /<div\s+id=["']root["'][^>]*><\/div>/i,
    () => `<div id="root" class="notranslate" translate="no"${hydrated ? ` data-prerendered-route="${canonicalPath}"` : ""}>${renderedApp}</div>`,
    "React root element",
  );

  const routeOutputPath = path.join(distDir, canonicalPath === "/" ? "index.html" : `${canonicalPath.slice(1)}.html`);
  await mkdir(path.dirname(routeOutputPath), { recursive: true });
  await writeFile(routeOutputPath, html, "utf8");
}

await viteBuild({
  root: frontendRoot,
  build: {
    // Let browsers resolve stack traces without embedding original source files.
    sourcemap: true,
    rollupOptions: { output: { sourcemapExcludeSources: true } },
  },
});

try {
  await viteBuild({
    root: frontendRoot,
    publicDir: false,
    build: {
      ssr: ssrEntry,
      outDir: temporarySsrDir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: {
        output: {
          entryFileNames: "prerender-entry.mjs",
        },
      },
    },
  });

  const routeModule = await import(`${pathToFileURL(ssrBundle).href}?v=${Date.now()}`);
  const sitemap = await readFile(path.join(distDir, "sitemap.xml"), "utf8");
  const paths = [...sitemap.matchAll(/<loc>https:\/\/podpilot\.space(\/[^<]*)<\/loc>/g)]
    .map((match) => match[1]).filter((route) => route !== "/cookie-policy");
  const publicAliases = [
    "/redbubble-upload-automation",
    "/teepublic-upload-automation",
    "/blog/ai-listing-generator-for-print-on-demand",
    "/help-center",
    "/who-is-behind-this-tool",
    "/privacy-policy",
    "/terms-of-service",
  ];
  const template = await readFile(path.join(distDir, "index.html"), "utf8");
  // A real 404 replaces the implicit SPA fallback. Keep direct app links routable.
  const appRoutes = [
    "login", "signup", "email-confirmed", "reset-password", "extension-installed",
    "extension-auth-success", "checkout", "thank-you", "dashboard", "dashboard/doctor", "dashboard/trends",
    "billing", "subscription", "profile", "affiliate", "tutorials", "admin", "admin/affiliates",
    ...["redbubble", "teepublic"].flatMap(platform =>
      ["", "/import", "/designs", "/editor"].map(tab => platform + tab)),
  ];
  const shell = template
    .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex">')
    .replace(/<link rel="canonical"[^>]*>/, "");
  for (const route of [...appRoutes, "404"]) {
    const file = path.join(distDir, route + ".html");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, route === "404" ? shell.replace(/<title>.*?<\/title>/, "<title>Page not found | PodPilot</title>") : shell);
  }
  for (const canonicalPath of new Set([...paths, ...publicAliases])) {
    await createPrerenderedHtml(routeModule, canonicalPath, template);
    console.log(`Prerendered ${canonicalPath}`);
  }
} finally {
  await rm(temporarySsrDir, { recursive: true, force: true });
}
