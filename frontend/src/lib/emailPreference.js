export function emailPreference(email, enabled, source) {
  return {
    marketing_emails: {
      enabled: enabled === true,
      address: email.trim().toLowerCase(),
      updated_at: new Date().toISOString(),
      source,
      version: "podpilot-offers-v1",
    },
  };
}

export function wantsOffers(user) {
  const preference = user?.user_metadata?.marketing_emails;
  return Boolean(user?.email_confirmed_at && user.email &&
    preference?.enabled === true && preference.address === user.email.trim().toLowerCase());
}
