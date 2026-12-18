export function pageTrail(name, path) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "PodPilot", item: "https://podpilot.space/" },
      { "@type": "ListItem", position: 2, name, item: "https://podpilot.space" + path },
    ],
  };
}
