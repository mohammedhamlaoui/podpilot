import { useEffect, useRef, useState } from "react";
import api from "../api/client";
import { formatUsd, SUBSCRIPTION_PRICES } from "../config/commercial";

const money = cents => formatUsd(cents / 100);
const endpoint = "/api/billing/plan-change";

export default function PlanChange({ target, onClose }) {
  const dialog = useRef(null);
  const sending = useRef(false);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    const controller = new AbortController();
    api.post(endpoint, target, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setQuote(data); })
      .catch(e => { if (!controller.signal.aborted) setError(e.response?.data?.detail || "Couldn’t load your price. Try again later."); });
    return () => { controller.abort(); element.close(); };
  }, [target]);

  async function confirm() {
    if (sending.current || !quote?.token) return;
    sending.current = true;
    setBusy(true);
    try {
      const { data } = await api.post(endpoint, { ...target, token: quote.token });
      if (!data.updated) throw new Error();
      setDone(true);
    } catch (e) {
      setError(e.response?.data?.detail || "Check Billing before trying again. We couldn’t verify the change.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="pp-change" aria-labelledby="change-title"
      onCancel={event => { event.preventDefault(); if (!busy && !done) onClose(); }}>
      <h2 id="change-title">{done ? "Plan updated" : "Review your plan change"}</h2>
      <p>{SUBSCRIPTION_PRICES[target.plan].name} · {target.cycle === "annual" ? "Annual" : "Monthly"}</p>
      {done ? <p role="status">Paddle confirmed the change. Your dashboard may take a moment to update.</p>
        : error ? <p role="alert">{String(error)}</p>
        : !quote ? <p role="status">Checking your price with Paddle…</p>
        : <>
          {quote.intro && <p>Your first-month discount applies until {quote.renews}. Both renews at the regular rate.</p>}
          <dl>
            <div><dt>Due now</dt><dd>{money(quote.due)}</dd></div>
            {quote.credit > 0 && <div><dt>Account credit</dt><dd>{money(quote.credit)}</dd></div>}
            <div><dt>Next bill · {quote.renews}</dt><dd>{money(quote.next)}</dd></div>
            <div><dt>Then every {target.cycle === "annual" ? "year" : "month"}</dt><dd>{money(quote.recurring)}</dd></div>
          </dl>
          <p>Changes take effect immediately. Access to any removed marketplace ends now. Paddle applies unused time to your balance and charges your saved payment method in USD.</p>
          <button type="button" className="primary-button" disabled={busy || !quote.token} onClick={confirm}>
            {busy ? "Updating…" : quote.due ? "Confirm and pay " + money(quote.due) : "Confirm change"}
          </button>
        </>}
      {(done || error) && <a href="/billing">View billing</a>}
      {!done && <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>{error ? "Close" : "Cancel"}</button>}
    </dialog>
  );
}
