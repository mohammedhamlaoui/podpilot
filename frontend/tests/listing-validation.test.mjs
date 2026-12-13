import test from "node:test";
import assert from "node:assert/strict";
import { firstListingIssue, isRedbubbleCopyLink, joinTagDraft, listingIssue } from "../src/utils/listingValidation.js";

const draft = { title: "Fox", description: "Sleeping fox", tags: "fox, woodland" };
const saved = { ...draft, primary_tag: "fox", supporting_tags: ["woodland"], copy_link: "https://www.redbubble.com/portfolio/images/123-fox/duplicate" };

test("only Redbubble work links are accepted", () => {
  for (const url of ["text", "https://redbubble.com/", "https://redbubble.com.evil.example/portfolio/images/123", "https://redbubble.com@evil.example/portfolio/images/123", "javascript:alert(1)"]) {
    assert.equal(isRedbubbleCopyLink(url), false);
  }
  assert.ok(isRedbubbleCopyLink("https://redbubble.com/people/art/works/123-fox"));
  assert.equal(listingIssue(saved, "redbubble"), "");
  assert.match(listingIssue(draft, "redbubble"), /link/);
});

test("all designs require complete listings, including inactive drafts", () => {
  assert.equal(firstListingIssue([draft, draft], "teepublic"), null);
  for (const field of ["title", "description", "tags"]) {
    assert.equal(firstListingIssue([draft, { ...draft, [field]: "  " }, draft], "teepublic").index, 1);
  }
  assert.match(listingIssue({...draft, tags: joinTagDraft("", "fox, woodland")}, "teepublic"), /main tag/);
  assert.match(listingIssue({...saved, supporting_tags: []}, "redbubble"), /supporting tags/);
});
