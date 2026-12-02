import { useEffect, useRef, useState } from "react";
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
      <div><h2>Your cookie choices</h2><p>PodPilot uses essential storage to run the site. You can choose what else to allow.</p><a href="/cookie-policy.html">Cookie Policy</a></div>
      <div className="pp-consent-actions">{decisions}<button type="button" onClick={open}>Customize preferences</button></div>
    </section>}
    {saved && <button type="button" className="pp-consent-shortcut" onClick={open}>Cookie settings</button>}
    <dialog ref={dialog} className="pp-consent pp-consent-dialog" aria-labelledby="cookie-heading">
      <h2 id="cookie-heading">Cookie preferences</h2>
      <p><strong>Strictly necessary · Always enabled</strong><br />Keeps sign-in, security, and requested workspace features working.</p>
      {categories.map(([key, title, description]) => <label key={key}>
        <span><strong>{title}</strong><br />{description}</span>
        <input type="checkbox" checked={Boolean(draft[key])} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />
      </label>)}
      <div className="pp-consent-actions">{decisions}<button type="button" onClick={() => commit(draft)}>Save preferences</button><button type="button" onClick={() => dialog.current.close()}>Close</button></div>
      <a href="/cookie-policy.html">Cookie Policy</a>
    </dialog>
  </>;
}
