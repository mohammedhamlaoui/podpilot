import { ArrowRight, ArrowUpRight } from "lucide-react";
import PublicHeader from "./PublicHeader";
import PublicFooter from "./PublicFooter";
import { guideHome, guides, guidePaths, sources } from "../content/toolGuides";
import { useSeo } from "../utils/useSeo";
import "../tool-guides.css";

export default function ToolGuide({ theme, setTheme, guidePath }) {
  const guide = guides[guidePath];
  const home = guidePath === guideHome;
  const heading = guide.heading || guide.label;
  const crumbs = [["Home", "/"], ["POD automation tools", guideHome]];
  if (!home) crumbs.push([heading, guidePath]);
  useSeo({
    title: guide.title,
    description: guide.description,
    canonical: guidePath,
    jsonLd: [{
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map(([name, path], i) => ({
        "@type": "ListItem", position: i + 1, name, item: "https://podpilot.space" + path,
      })),
    }],
  });

  return (
    <div className="landing-page">
      <PublicHeader theme={theme} setTheme={setTheme} activePath={guidePath} />
      <main className="tool-guide">
        <nav aria-label="Breadcrumb">
          {crumbs.slice(0, -1).map(([name, path]) => <a key={path} href={path}>{name}</a>)}
          <span aria-current="page">{guide.label}</span>
        </nav>
        <h1>{heading}</h1>
        <p className="guide-answer">{guide.answer}</p>
        <div className="guide-actions">
          <a href="/pricing">See PodPilot plans <ArrowRight size={17} aria-hidden="true" /></a>
          <a href={guide.link?.[0] || "/listing-doctor"}>{guide.link?.[1] || "Check a listing for free"}</a>
        </div>
        <h2>{guide.question}</h2>
        <dl>
          {guide.options.map(([name, fit, detail]) => (
            <div key={name}>
              <dt><a href={sources[name]}>{name}{name !== "PodPilot" && <ArrowUpRight aria-hidden="true" size={15} />}</a></dt>
              <dd><strong>{fit}</strong>{detail}</dd>
            </div>
          ))}
        </dl>
        <section>
          <h2>{guide.tip}</h2>
          <p>{guide.example}</p>
        </section>
        <small>By PodPilot · Based on the linked product pages, reviewed December 18, 2026. Prices are standard monthly rates in USD before promotions. {guide.reference && <a href={guide.reference}>Check MerchGhost pricing</a>}</small>
        <h2>Compare more upload tools</h2>
        <div className="guide-links">
          {guidePaths.filter(path => path !== guidePath).map(path => (
            <a key={path} href={path}>{guides[path].label}<ArrowRight size={16} aria-hidden="true" /></a>
          ))}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
