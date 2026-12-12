# PodPilot sales search strategy

## Audit and priorities

The initial 30 sitemap URLs had distinct titles and descriptions, one H1 and matching canonicals. The blog exposed authoring keywords, the article schema was client-only, and the analytics allowlist omitted article paths. The original Listing Doctor led with the product name. Its checker and sales example stay on the same URL.

Priorities reflect the fit between the query and the user's next action. No search volume or difficulty estimates are assumed.

| Priority | Query and intent | Destination | Useful next step |
| --- | --- | --- | --- |
| 1 | Why are my Redbubble designs not selling? | /blog/why-redbubble-designs-arent-selling | Distinguish missing visibility from product and price issues before trying the checker |
| 1 | Best Redbubble tags | /blog/redbubble-tags-guide | Remove repetitions and test a short list |
| 1 | Print on demand listing optimization | /blog/pod-listing-optimization | Check a draft or compare it with the original artwork |
| 2 | How to get more sales on Redbubble, Redbubble SEO tips, how to increase traffic to Redbubble | /blog/how-to-get-more-sales-on-redbubble | Separate sources of traffic and improve a specific product page |
| 2 | How to get more sales on TeePublic | /blog/how-to-get-more-sales-on-teepublic | Check search eligibility, choose a main tag and plan a direct promotion |

Listing Doctor is the action page for all five guides. Keep top-level sales questions and troubleshooting separate. Cite marketplace documentation in each article where rules or eligibility matter. Recheck those references when platform policies change.

## Measurement

With analytics consent, page_view covers named public pages and published blog slugs. organic_visit indicates a recognized search referrer without a detected paid click. It misses stripped referrers and cannot identify every paid click. No incoming query, design text or user ID is included in these event parameters.

Use listing_doctor_view, listing_analysis_started, listing_analysis_completed, sign_up, listing_signup_completed and first_design_import. Registration refers to a new Supabase email signup response, not confirmation. The doctor-specific event also needs the same-tab signup marker. First import is a browser-deduplicated estimate based on persisted rows across both marketplaces. Prior deletions or unavailable consent can affect it.

Review search queries, impressions and clicks by canonical page in Search Console. In GA4 compare organic landing sessions with checker starts and completions, then registrations and first imports. Separate logged-in bulk activity from first-time discovery when interpreting repeat events. Check consent and tag delivery in DebugView before treating missing events as zero.

## Validation

From frontend, run npm run build, python tests/sales_seo.py, node tests/sales_analytics.mjs and python tests/listing_doctor_browser.py. Mobile DOM timing uses local assets, without real network latency. Monitor field performance separately.
