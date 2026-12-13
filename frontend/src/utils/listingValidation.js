export function splitTagDraft(value) {
  const raw = String(value || "");
  const commaIndex = raw.indexOf(",");
  if (commaIndex < 0) {
    return { main: raw, supporting: "" };
  }
  return {
    main: raw.slice(0, commaIndex),
    supporting: raw.slice(commaIndex + 1).replace(/^\s+/, ""),
  };
}

export function joinTagDraft(mainTag, supportingTags) {
  const main = String(mainTag || "");
  const supporting = String(supportingTags || "");
  if (!supporting) return main;
  return `${main}, ${supporting}`;
}

// Accept the two work URL formats supported by the extension's getDuplicateUrl.
export function isRedbubbleCopyLink(value) {
  const raw = String(value || "").trim();
  if (!/^https?:\/\/(?:www\.)?redbubble\.com\//i.test(raw) || /[\s\\]/.test(raw)) return false;
  try {
    const { pathname } = new URL(raw);
    return /^\/(?:portfolio\/images|people\/[^/]+\/works)\/\d+(?:[-/]|$)/.test(pathname);
  } catch {
    return false;
  }
}

export function listingIssue(listing, marketplace) {
  const draft = typeof listing?.tags === "string" && !("main_tag" in listing || "primary_tag" in listing);
  const { main, supporting } = draft ? splitTagDraft(listing.tags) : {
    main: listing?.main_tag || listing?.primary_tag,
    supporting: listing?.supporting_tags,
  };
  const missing = [];
  if (!listing?.title?.trim()) missing.push("title");
  if (!String(main || "").replaceAll(",", "").trim()) missing.push("main tag");
  if (!String(supporting || "").replaceAll(",", "").trim()) missing.push("supporting tags");
  if (!listing?.description?.trim()) missing.push("description");
  if (marketplace === "redbubble" && !isRedbubbleCopyLink(listing?.copy_link)) {
    missing.push("a valid Redbubble design link");
  }
  return missing.length ? "Please add " + missing.join(", ") + "." : "";
}

export function firstListingIssue(listings, marketplace) {
  for (const [index, listing] of listings.entries()) {
    const issue = listingIssue(listing, marketplace);
    if (issue) return { index, message: "Design " + (index + 1) + " of " + listings.length + ": " + issue };
  }
  return null;
}
