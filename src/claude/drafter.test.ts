import { describe, expect, it } from "vitest";
import type { LinkedInPost } from "../leads/post.js";
import { fakeClient, memoryCap } from "../test-helpers.js";
import { draftReply } from "./drafter.js";
import type { PostScore } from "./scorer.js";

const post: LinkedInPost = {
  id: "p2",
  url: "https://www.linkedin.com/feed/update/urn:li:activity:2",
  text: "We need someone to automate our Xero invoicing from Shopify orders. UK based.",
  authorName: "Alex Hart",
  authorLocation: "Manchester, England, United Kingdom",
};

const score: PostScore = {
  is_requirement: true,
  poster_type: "direct_client",
  category: "automation_or_integration",
  client_country: "GB",
  country_confidence: "high",
  outside_india: true,
  fit_score: 8,
  reason: "UK business wants a Shopify-to-Xero integration.",
};

describe("draftReply", () => {
  it("returns the comment and DM Claude wrote", async () => {
    const { cap } = memoryCap();
    const draft = { comment: "Are refunds handled too?", dm: "Hi Alex, ..." };
    const { client } = fakeClient({ parsed_output: draft });
    await expect(draftReply(client, cap, post, score)).resolves.toEqual(draft);
  });

  it("passes the screening notes and the fenced post at high effort", async () => {
    const { cap } = memoryCap();
    const { client, parse } = fakeClient({ parsed_output: { comment: "c", dm: "d" } });
    await draftReply(client, cap, post, score);
    const params = parse.mock.calls[0]![0];
    expect(params.messages[0].content).toContain("client_country=GB");
    expect(params.messages[0].content).toContain(`<post_text>\n${post.text}\n</post_text>`);
    expect(params.output_config.effort).toBe("high");
  });
});
