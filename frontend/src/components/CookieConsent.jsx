import { useEffect, useRef, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { denied, readConsent, saveConsent } from "../lib/consent";
import "./cookie-consent.css";

const categories = [
  ["analytics", "Analytics", "Helps us understand how people use PodPilot."],
  ["marketing", "Marketing and advertising", "Allows referral attribution and advertising measurement when configured."],
  ["preferences", "Preferences and personalization", "Remembers optional settings such as your color theme."],
];

export default function CookieConsent() {
  const [saved, setSaved] = useState(readConsent);
  const [draft, setDraft] = useState(denied);
  const dialog = useRef(null);
  function open() {
    setDraft(saved || denied);
    if (!dialog.current.open) dialog.current.showModal();
  }
  useEffect(() => {
    window.addEventListener("podpilot:cookie-settings", open);
    return () => window.removeEventListener("podpilot:cookie-settings", open);
  }, [saved]);
  function commit(choice) {
    setSaved(saveConsent(choice));
    dialog.current.close();
  }
  const decisions = <>
    <button type="button" onClick={() => commit(denied)}>Reject optional cookies</button>
    <button type="button" onClick={() => commit({ analytics: true, marketing: true, preferences: true })}>Accept all</button>
  </>;
  return <>
    {!saved && <section className="pp-consent pp-consent-banner" aria-label="Cookie choices">
      <div className="pp-consent-intro"><ShieldCheck aria-hidden="true" /><div><h2>Your cookie choices</h2><p>Choose which optional cookies PodPilot can use.</p><a href="/cookie-policy.html">Cookie Policy</a></div></div>
      <div className="pp-consent-actions">{decisions}<button type="button" onClick={open}>Customize preferences</button></div>
    </section>}
    <dialog ref={dialog} className="pp-consent pp-consent-dialog" aria-labelledby="cookie-heading">
      <header className="pp-consent-heading"><ShieldCheck aria-hidden="true" /><h2 id="cookie-heading">Cookie preferences</h2><button type="button" aria-label="Close preferences" onClick={() => dialog.current.close()}><X size={18} /></button></header>
      <div className="pp-consent-category"><span><strong>Strictly necessary</strong><br />Keeps sign-in, security, and workspace features working.</span><small>Always on</small></div>
      {categories.map(([key, title, description]) => <label key={key}>
        <span><strong>{title}</strong><br />{description}</span>
        <input type="checkbox" role="switch" checked={Boolean(draft[key])} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />
      </label>)}
      <div className="pp-consent-actions">{decisions}<button type="button" className="pp-consent-save" onClick={() => commit(draft)}>Save preferences</button></div>
      <a href="/cookie-policy.html">Cookie Policy</a>
    </dialog>
  </>;
}
