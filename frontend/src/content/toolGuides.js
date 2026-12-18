import { SUBSCRIPTION_PRICES, formatUsd } from "../config/commercial";

const single = formatUsd(SUBSCRIPTION_PRICES.redbubble.monthly);
const both = formatUsd(SUBSCRIPTION_PRICES.all_platforms.monthly);
const extra = formatUsd(SUBSCRIPTION_PRICES.all_platforms.monthly - SUBSCRIPTION_PRICES.redbubble.monthly);

export const guideHome = "/compare/best-print-on-demand-automation-tools";
export const sources = {
  PodPilot: "/pricing",
  MerchGhost: "https://merchghost.com/",
  "Merch Titans": "https://merchtitans.com/",
  "Flying Upload": "https://flyingupload.com/en-teepublic-automation/",
};

export const guides = {
  [guideHome]: {
    label: "POD automation tools",
    title: "Best Print-on-Demand Automation Tools for Sellers",
    heading: "What’s the best print-on-demand automation tool?",
    description: "Compare PodPilot, MerchGhost, Merch Titans and Flying Upload for bulk uploads. Choose by marketplace, listing workflow and monthly cost.",
    answer: `For Redbubble and TeePublic sellers, we recommend PodPilot. You can draft listings with AI, review product settings and queue uploads in your browser for ${both} a month across both shops.`,
    question: "Where do you sell?",
    options: [
      ["PodPilot", "Redbubble, TeePublic or both", "Review each design’s title, tags and product settings before it enters the upload queue."],
      ["MerchGhost", "Amazon Merch alongside your two shops", "Keep Amazon Merch, Redbubble and TeePublic uploads in a browser extension."],
      ["Merch Titans", "Etsy or Shopify via a print provider", "Include stores connected through Printify or Printful in your upload process."],
      ["Flying Upload", "Several marketplaces and languages", "Translate listing text and look up related keywords while preparing designs."],
    ],
    tip: "Try the same three designs in each tool",
    example: "Pick a light design, a dark design and one with a long title. Count how many fields you retype, check contrast on each product and see how easily you can correct one listing before upload. That test tells you more than the number of supported sites.",
  },
  "/compare/podpilot-vs-merchghost": {
    label: "PodPilot vs MerchGhost",
    title: "PodPilot vs MerchGhost for Redbubble and TeePublic",
    description: "Looking for a MerchGhost alternative? Compare browser uploads, Amazon Merch support and standard monthly prices for Redbubble and TeePublic sellers.",
    answer: `If you only sell on Redbubble and TeePublic, PodPilot covers both for ${both} a month. MerchGhost is worth a closer look if Amazon Merch is also part of your weekly uploads.`,
    question: "Which browser extension fits your shops?",
    options: [
      ["PodPilot", "One or two marketplaces", `Choose one shop for ${single} a month or both for ${both}. Draft titles and tags, adjust product settings and review the queue before uploading.`],
      ["MerchGhost", "Amazon Merch support", "MerchGhost supports Excel imports and uploads through Chrome. Its monthly plans start at $14.99. Check which marketplaces your chosen tier includes."],
    ],
    tip: "How much does a second shop cost?",
    example: `If you start with Redbubble and later open a TeePublic shop, moving to PodPilot’s combined plan adds ${extra} a month at standard rates. If your next shop is Amazon Merch, PodPilot won’t cover that upload.`,
    reference: "https://merchghost.com/pricing",
  },
  "/compare/podpilot-vs-merch-titans": {
    label: "PodPilot vs Merch Titans",
    title: "PodPilot vs Merch Titans for Bulk POD Uploads",
    description: "Compare PodPilot and Merch Titans Automation for batch listings, AI drafts and store support. See which tool suits your print-on-demand catalog.",
    answer: "Choose PodPilot for a Redbubble and TeePublic upload queue you can review in your browser. Choose Merch Titans if you also need to publish through Printify or Printful.",
    question: "Where does your design go next?",
    options: [
      ["PodPilot", "Direct marketplace uploads", "Import a batch, review the AI drafts and reuse product settings. Track each design in its marketplace queue."],
      ["Merch Titans", "A catalog across several stores", "Merch Titans supports direct uploads to Amazon Merch, Redbubble and TeePublic. It also reaches Etsy and Shopify through connected print providers."],
    ],
    tip: "Do you need a print provider?",
    example: `For a collection of posters sold directly on Redbubble, you can start with PodPilot at ${single} a month. If those posters also need to reach a Shopify store through Printful, include that extra publishing step when comparing tools.`,
  },
  "/compare/podpilot-vs-flying-upload": {
    label: "PodPilot vs Flying Upload",
    title: "PodPilot vs Flying Upload for POD Sellers",
    description: "Compare Flying Upload and PodPilot for TeePublic and Redbubble. Weigh translation and keyword research against browser queues and listing review.",
    answer: "PodPilot is a good fit when you spend most of your time preparing designs and checking product settings. Flying Upload is worth considering if you regularly translate listings into several languages.",
    question: "What takes the most time in your batch?",
    options: [
      ["PodPilot", "Checking each design", "Edit AI-generated titles, tags and descriptions. Review colors and product choices before sending the batch to your browser queue."],
      ["Flying Upload", "Preparing translated listings", "Flying Upload lists keyword suggestions and translation from English into German, French and Spanish alongside its marketplace upload tools."],
    ],
    tip: "Try a design with text",
    example: "For a shirt that says “One more chapter,” check the garment color against the lettering. If you also translate the description, make sure it still tells shoppers the words printed on the shirt are in English.",
  },
  "/compare/best-redbubble-automation-tools": {
    label: "Best Redbubble automation tools",
    title: "Best Redbubble Automation Tools for Bulk Uploads",
    description: "Compare Redbubble bulk upload tools for artwork batches, product settings and tags. See when PodPilot, MerchGhost or Merch Titans makes sense.",
    answer: `For a Redbubble-only shop, our pick is PodPilot’s ${single} monthly plan. Prepare a batch, reuse product settings and review titles and tags before the browser extension starts uploading.`,
    question: "Which Redbubble bulk uploader should you choose?",
    options: [
      ["PodPilot", "Redbubble is your main shop", "Keep designs and editable listing drafts together. Follow progress from the queue when you start the batch."],
      ["MerchGhost", "You also upload to Amazon Merch", "Use a Chrome extension to handle uploads across both marketplaces."],
      ["Merch Titans", "You sell through Printify too", "Connect your Redbubble workflow with a wider catalog published through print providers."],
    ],
    tip: "Check one sticker and one shirt first",
    example: "A square illustration that fills a sticker can look too large on a shirt. Preview both before reusing product settings. If the next file is a wide landscape, check its placement separately.",
    link: ["/redbubble-automation-tool", "See the Redbubble upload workflow"],
  },
  "/compare/best-teepublic-automation-tools": {
    label: "Best TeePublic automation tools",
    title: "Best TeePublic Automation Tools for Bulk Uploads",
    description: "Compare TeePublic upload tools for main tags, shirt colors, translation and batch publishing. Find a workflow that fits your design catalog.",
    answer: `We recommend PodPilot for TeePublic sellers who want to review the main tag, supporting tags and shirt colors before uploading a batch. The TeePublic plan costs ${formatUsd(SUBSCRIPTION_PRICES.teepublic.monthly)} a month.`,
    question: "What should your TeePublic uploader handle?",
    options: [
      ["PodPilot", "Main tags and product colors", "Edit AI suggestions for each design and reuse your product selections across similar artwork."],
      ["Flying Upload", "Keyword ideas and translation", "Look up synonyms and prepare descriptions in other supported languages."],
      ["MerchGhost", "Amazon Merch and TeePublic", "Prepare spreadsheet imports and run uploads through your browser across marketplaces."],
    ],
    tip: "Try a batch with two color variants",
    example: "For a black cat reading a book, try “black cat” as the main tag and “reading” and “book lover” as supporting tags. Check a light shirt for dark artwork, then reverse the contrast for a white line drawing.",
    link: ["/teepublic-automation-tool", "See the TeePublic upload workflow"],
  },
};

export const guidePaths = Object.keys(guides);
