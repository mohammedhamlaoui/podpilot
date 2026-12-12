const redbubble = "how-to-get-more-sales-on-redbubble";
const teepublic = "how-to-get-more-sales-on-teepublic";
const diagnosis = "why-redbubble-designs-arent-selling";
const tags = "redbubble-tags-guide";
const optimization = "pod-listing-optimization";

export const salesGuides = [
  {
    slug: redbubble,
    imageAlt: "Mountain artwork on a tote, mug and stickers",
    title: "How to Get More Sales on Redbubble",
    category: "Redbubble Guides",
    related: [diagnosis, tags, optimization],
    metaDescription: "Learn how to increase traffic to your Redbubble shop, choose a product preview and test listing changes against real visits and orders.",
    intro: "Pick one piece you already like and open its public product page on your phone. Can you tell what the design shows, read any lettering and see why someone would want that particular product? Start with the first question you cannot answer.",
    sections: [
      {
        heading: "Choose an audience you can actually reach",
        body: "Suppose you draw a set of garden birds. A general wildlife fan might enjoy it. A beginner birdwatcher who just learned to recognize a chickadee has a more specific reason to click. Write down what that person would recognize and where you could show them the work.",
        points: [
          "Choose a design with a distinctive subject and an existing public link.",
          "Write a short search phrase from a buyer’s perspective, such as “black-capped chickadee illustration”. Use a species name only if you can identify it confidently.",
          "Choose a product where the detail survives at actual viewing size. Fine feather lines that work on a print can disappear on a small sticker.",
        ],
      },
      {
        heading: "Redbubble SEO tips for the first screen",
        body: "Replace a vague title like “Backyard Friends No. 4” with “Black-Capped Chickadee on a Pine Branch”. Keep the series name in the description if it matters to collectors. In the first sentence, mention the ink texture and the pine cone the bird is perched above. Check that the product preview actually shows both.",
        points: [
          "Use the [Redbubble tags guide](/blog/redbubble-tags-guide) to choose distinct phrases for the subject, setting and style.",
          "Run a [free title and tag check](/listing-doctor) and reject any suggested detail you cannot point to in the artwork.",
        ],
      },
      {
        heading: "How to increase traffic to Redbubble",
        body: "Make one useful post for the audience you chose. A close-up of the bird beside a sketch explaining its markings gives birdwatchers a reason to pause. Follow it with the finished product and a direct link to that item. Check that the link works while signed out.",
        points: [
          "Choose a channel where you already participate and where product links are allowed.",
          "Use a different post for a different audience. A drawing community may be more interested in how you built the feather texture.",
          "Record the posting date and destination. Redbubble’s [Artist Analytics Dashboard](https://help.redbubble.com/hc/en-us/articles/360001342326-Artist-Analytics-Dashboard) can help you compare traffic sources.",
        ],
      },
      {
        heading: "Decide what to repeat",
        body: "Compare two periods of similar length and note promotions or seasonal changes. If a post sends visitors but orders stay flat, inspect the product page and delivered price before paying for more traffic. A few visits are too little evidence to declare a winner.",
        points: [
          "Keep a simple log of the date, product link, change, visits and orders. Keep shop-wide numbers separate from individual product results.",
          "When a subject consistently draws interest, try a complementary piece. Use the [Redbubble upload workflow](/redbubble-automation-tool) to review each design’s copy before publishing a collection.",
        ],
      },
    ],
  },
  {
    slug: teepublic,
    imageAlt: "Tiger graphic on a charcoal T-shirt",
    title: "How to Get More Sales on TeePublic",
    category: "TeePublic Guides",
    related: [optimization, redbubble, "how-to-bulk-upload-designs-to-teepublic"],
    metaDescription: "Check TeePublic search eligibility, choose a main tag, improve shirt previews and bring interested shoppers directly to your storefront.",
    intro: "Before you rewrite a single tag, find out whether shoppers can discover your designs through TeePublic’s own search. That answer changes where it makes sense to spend your next hour.",
    sections: [
      {
        heading: "Check account category first",
        body: "Look in your TeePublic account settings. According to [TeePublic’s search eligibility guidance](https://teepublic.zendesk.com/hc/en-us/articles/28584065559447-Why-are-my-Apprentice-account-designs-not-visible-in-search), Artisan accounts are eligible for site search. Apprentice and Pending accounts are not. Eligibility alone does not promise placement.",
        points: [
          "If you are eligible, review whether the main tag matches what someone would type to find this exact artwork.",
          "If you are not eligible, prioritize direct product links, your storefront and promotions you can share with your audience. Changing tags cannot change account eligibility.",
        ],
      },
      {
        heading: "Give the main tag one clear job",
        body: "Imagine a raccoon wearing a climbing harness, reaching for a chalk bag. For a climbing audience, “rock climbing” is a plausible main tag. For a wildlife illustration where the harness is barely visible, “raccoon” might fit better. Choose the subject that delivers on the shopper’s expectation.",
        points: [
          "Try a title such as “Chalk Bag Bandit — Rock Climbing Raccoon”. Put the joke and its subject together.",
          "Use supporting tags for distinct details such as “chalk bag”, “raccoon” and “cartoon”. Avoid unrelated sports.",
          "Read [TeePublic’s tagging examples](https://www.teepublic.com/blog/tagging-101) and put the main tag first when you [check your TeePublic listing](/listing-doctor).",
        ],
      },
      {
        heading: "Test the shirt as a thumbnail",
        body: "Shrink the product preview to the size of a phone search result. If the harness merges into a dark shirt, try a lighter default color. Check the smallest lettering and switch off colors that make the joke unreadable. Review other products individually because the same artwork may sit differently.",
        points: [
          "Ask someone to describe the design after a quick glance. If they miss the climbing reference, fix the contrast or scale first.",
          "Check the [TeePublic preparation workflow](/teepublic-automation-tool) when applying settings across a batch. Review exceptions before upload.",
        ],
      },
      {
        heading: "Make a direct visit worth the click",
        body: "Share a short drawing clip with the finished shirt visible at the end. Link directly to the featured design and use a caption that names the joke. If you have a collection of climbing characters, make it easy to find the other pieces from your storefront.",
        points: [
          "Look at outbound clicks on the channel you used and orders in your seller account for the same dates.",
          "A sales spike during a marketplace promotion may have several causes. Repeat the test outside the promotion before changing your whole catalogue.",
        ],
      },
    ],
  },
  {
    slug: diagnosis,
    imageAlt: "Artist comparing a fox sticker with its product listing",
    title: "Why Are My Redbubble Designs Not Selling?",
    category: "Redbubble Guides",
    related: [redbubble, tags, optimization],
    metaDescription: "Find where Redbubble shoppers drop off. Check listing visibility, incoming traffic, product previews and pricing before rewriting your entire shop.",
    intro: "Zero orders can mean very different things. A hidden listing, a weak thumbnail and an expensive delivery option each call for a different fix. Follow the first branch below that matches the evidence you have.",
    sections: [
      {
        heading: "The public link does not work",
        body: "Copy the link a customer would use and open it in a private browser window. If it takes you to an editing screen or an unavailable page, fix that before sharing it again. Check the work’s visibility, enabled products and any account or review notices.",
        points: [
          "Try the storefront link and the product link separately. Record which one fails.",
          "If the work is under review, follow the marketplace notice. Repeated metadata edits cannot resolve an account restriction.",
        ],
      },
      {
        heading: "The link works but almost nobody visits",
        body: "A public listing is not guaranteed to appear in marketplace results. [Redbubble explains its search limitations](https://help.redbubble.com/hc/en-us/articles/15802770096020-Why-isn-t-my-work-showing-up-in-Redbubble-s-search-results). Searching for your own title once tells you very little about buyer demand.",
        points: [
          "Write down three words a stranger would use for the artwork without seeing your title. Compare them with your current title and tags.",
          "Use [Listing Doctor to check keyword relevance](/listing-doctor). Change one unclear phrase, then try a direct link in a relevant post.",
          "If you only have shop-level data, avoid treating every visit as a view of that particular design.",
        ],
      },
      {
        heading: "People visit but the design looks different on the product",
        body: "Compare the social post with the actual item. A detailed panoramic landscape might look beautiful in a post and lose its focal point on a phone case. If the shopper has to hunt for the version they saw, link to that version instead.",
        points: [
          "Review edge cropping, background contrast, transparent areas and the size of text. Inspect the product page at phone width.",
          "Check price and delivery options for the intended destination where available. Compare like products and sizes before adjusting margins.",
        ],
      },
      {
        heading: "You changed everything and still cannot tell what helped",
        body: "Start a new baseline. For example, leave tags and price unchanged while you test a clearer product preview. Record the date, what changed and where you shared the link. If traffic is sparse, allow more time before drawing conclusions.",
        points: [
          "If targeted visits rise but orders do not, ask a potential buyer what they expected and what stopped them.",
          "If the page is clear and traffic is still low, use this [Redbubble traffic and sales plan](/blog/how-to-get-more-sales-on-redbubble) to test another audience.",
        ],
      },
    ],
  },
  {
    slug: tags,
    imageAlt: "Illustrated mushroom stickers alongside kraft tags",
    title: "Redbubble Tags Guide: How to Choose the Best Tags",
    category: "Redbubble Guides",
    related: [redbubble, diagnosis, teepublic],
    metaDescription: "Build a focused Redbubble tag list from the subject, style and audience of your artwork. Follow a worked example and remove repetitive keywords.",
    intro: "The best Redbubble tags for a watercolor mushroom print are unlikely to be the best tags for a mushroom pun. One shopper wants botanical art. The other might be looking for a joke. Here is how to build a tag list you can explain.",
    sections: [
      {
        heading: "Start with a visual inventory",
        body: "Cover the title and describe the artwork out loud. Imagine three red mushrooms with white spots, fern leaves and fine ink outlines on a cream background. Write down what you see before adding an audience or occasion.",
        points: [
          "Subject — mushroom illustration, red toadstool.",
          "Setting and details — fern leaves, forest floor.",
          "Style and medium — botanical art, ink drawing, watercolor if that describes the work.",
          "Audience or interest — mycology if the illustration genuinely fits a mushroom enthusiast’s search.",
        ],
      },
      {
        heading: "Choose phrases that add something",
        body: "A draft like “mushroom, mushrooms, mushroom art, mushroom design, mushroom gift, mushroom lover gift” spends most of its space repeating one idea. Keep the clearest phrase and use the space to describe other visible features.",
        points: [
          "A tighter example is “mushroom illustration, red toadstool, fern leaves, forest floor, botanical art, ink drawing, mycology”.",
          "Remove “funny mushroom” if there is no joke and “vintage” if the style is contemporary. An irrelevant click can leave a shopper disappointed.",
          "Check [Redbubble’s current tag guidance](https://help.redbubble.com/hc/en-us/articles/360047166432-How-do-I-tag-my-designs). It allows up to 15 tags with up to 50 characters each. You can stop sooner.",
        ],
      },
      {
        heading: "Run the search-result test",
        body: "Take each phrase in isolation and imagine the first page of results. Would a person searching for that phrase be glad to see this design? “Forest floor” fits the illustrated scene. “Camping” needs a stronger connection than simply being outdoors.",
        points: [
          "Paste your draft into the [Redbubble listing checker](/listing-doctor) to review repetition and missing concepts. Keep only suggestions you can justify.",
          "If a precise term depends on a species, location or technique, verify it before publishing. Avoid unrelated brand names and trending phrases.",
        ],
      },
      {
        heading: "Adapt the list for a collection",
        body: "Two drawings can share “botanical art” while needing different subject tags. Swap the fern and mushroom terms for the actual details in the next piece. A related set still needs a reason for each design to appear in a different search.",
        points: [
          "Keep one column for shared style terms and another for design-specific details in your [metadata spreadsheet](/blog/prepare-excel-metadata-for-pod-uploads).",
          "For TeePublic, choose a single main tag before transferring supporting phrases. See the [TeePublic sales guide](/blog/how-to-get-more-sales-on-teepublic).",
        ],
      },
    ],
  },
  {
    slug: optimization,
    imageAlt: "Blue bicycle illustration on a tablet and printed T-shirt",
    title: "Print on Demand Listing Optimization: A Practical Guide",
    category: "Listing Optimization",
    related: [redbubble, teepublic, tags],
    metaDescription: "Turn a print-on-demand design into a clear title, useful description and focused tags. Compare Redbubble and TeePublic examples before publishing.",
    intro: "A listing has two jobs. It helps the right person find a design, then helps them decide whether the product matches what they had in mind. Work through one example before applying the same process to a batch.",
    sections: [
      {
        heading: "Write a one-sentence buyer brief",
        body: "Try this prompt: “Someone looking for ___ would recognize ___ in this artwork.” For a drawing of a bicycle with a basket of daisies, a city cyclist might recognize a relaxed weekend ride. A racing cyclist searching for a road bike would probably expect something else.",
        points: [
          "List the visible subject, a distinguishing detail and the mood. Use the mood only if the picture supports it.",
          "If you have no draft, create one with the [AI listing generator](/ai-listing-generator). If you already have copy, [review it with Listing Doctor](/listing-doctor).",
        ],
      },
      {
        heading: "Rewrite the title and the first sentence",
        body: "“Cool Gift for Everyone” gives the shopper no clue about the image. “Blue City Bicycle with a Daisy Basket” names the subject and a memorable detail. The description can then explain the scene without repeating the title word for word.",
        points: [
          "Example description: “A bunch of daisies spills over a blue bike’s handlebars in this line drawing for slow Sunday rides and trips to the flower market.”",
          "Remove claims about fabric, fit or shipping unless you have checked them for the exact item. Artwork descriptions often appear on several products.",
        ],
      },
      {
        heading: "Use a different tag decision for each marketplace",
        body: "For Redbubble, try a small set of complementary phrases such as “city bicycle”, “daisy basket”, “flower market” and “line art”. For TeePublic, choose “city bicycle” as the main tag if it captures the central idea, then use the other details as supporting tags.",
        points: [
          "Read the [Redbubble tag selection guide](/blog/redbubble-tags-guide) for a second example.",
          "Check the image and copy side by side. If the flowers are roses, change every mention of daisies, including the tags.",
        ],
      },
      {
        heading: "Check one listing before changing fifty",
        body: "Preview the product on a phone. Make sure a shopper can see the basket and tell the illustration apart from the other bikes in your collection. Save the original title and note your edit date so you can reverse an unhelpful change.",
        points: [
          "For saved PodPilot designs, compare the suggested title, tags and description in the editor. Apply only the parts that fit and save when ready.",
          "For a batch, group similar designs, review exceptions and check each primary subject. An improved quality score is a reason to inspect the copy, not evidence of future orders.",
        ],
      },
    ],
  },
].map(guide => ({
  ...guide,
  salesGuide: true,
  readTime: "2 min read",
  image: `/blog/${guide.slug}.jpg`,
  cta: "Optimize your Redbubble or TeePublic listing free with PodPilot.",
}));
