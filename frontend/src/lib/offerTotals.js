// Paddle.js event totals are in major currency units, unlike the REST API.
export function offerTotals(data, transactionId) {
  const t = data?.totals;
  if (!transactionId || data?.transaction_id !== transactionId || !t ||
      !/^[A-Z]{3}$/.test(data.currency_code) ||
      ![t.subtotal, t.discount, t.tax, t.total].every(Number.isFinite) || t.discount <= 0) return null;
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: data.currency_code });
  const renewal = data.recurring_totals?.total;
  return {
    transactionId,
    original: money.format(t.subtotal),
    savings: money.format(t.discount),
    tax: money.format(t.tax),
    credit: t.credit > 0 ? money.format(t.credit) : null,
    due: money.format(Number.isFinite(t.balance) ? t.balance : t.total),
    renewal: Number.isFinite(renewal) ? money.format(renewal) : null,
  };
}
