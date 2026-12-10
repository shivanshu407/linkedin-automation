import { describe, expect, it } from "vitest";
import type { LinkedInPost } from "../leads/post.js";
import { memoryDeps } from "../test-helpers.js";
import { sampleVoice } from "../sender/fixtures.js";
import { COMPANY_FACTS, draftReply, drafterSystem, reviseDraft } from "./drafter.js";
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
    const draft = { comment: "Are refunds handled too?", dm: "Hi Alex, ..." };
    const { deps } = memoryDeps({ parsed_output: draft });
    await expect(draftReply(deps, post, score)).resolves.toEqual(draft);
  });

  it("passes the screening notes and the fenced post at high effort", async () => {
    const { deps, parse } = memoryDeps({ parsed_output: { comment: "c", dm: "d" } });
    await draftReply(deps, post, score);
    const params = parse.mock.calls[0]![0];
    expect(params.messages[0].content).toContain("client_country=GB");
    expect(params.messages[0].content).toContain(`<post_text>\n${post.text}\n</post_text>`);
    expect(params.output_config.effort).toBe("high");
  });
});

describe("reviseDraft", () => {
  it("sends the current draft and the founder's instructions, logged as a revise call", async () => {
    const { deps, parse } = memoryDeps({ parsed_output: { comment: "c2", dm: "d2" } });
    const out = await reviseDraft(deps, post, score, { comment: "old comment", dm: "old dm" }, "drop the time-zone line");
    expect(out).toEqual({ comment: "c2", dm: "d2" });
    const params = parse.mock.calls[0]![0];
    const content: string = params.messages[0].content;
    expect(content).toContain("<comment>old comment</comment>");
    expect(content).toContain("<sender_instructions>drop the time-zone line</sender_instructions>");
    expect(content).toContain(`<post_text>\n${post.text}\n</post_text>`);
  });
});

describe("drafting tone", () => {
  it("positions Acceleret as an established 5-year company and forbids underselling", () => {
    const system = drafterSystem(sampleVoice);
    expect(system).toContain("5 years in business");
    expect(system).not.toMatch(/small (senior )?(software )?team from India/);
    expect(system).toContain('Never undersell: no "small team"');
    expect(system).toContain("Never oversell either");
    expect(drafterSystem()).toContain(COMPANY_FACTS);
  });

  it("gives the drafter the sender's real work so it can cite it, and only that", () => {
    const system = drafterSystem(sampleVoice, "Experience:\n- Founder at Techgeekz Services (5 yrs)");
    expect(system).toContain("## Their background and work (from their own LinkedIn profile and posts)");
    expect(system).toContain("- Founder at Techgeekz Services (5 yrs)");
    expect(system).toContain("Never invent clients, case studies, numbers");
  });

  it("uses the stored background when drafting", async () => {
    const { deps, parse } = memoryDeps({ parsed_output: { comment: "c", dm: "d" } });
    await draftReply({ ...deps, voice: () => sampleVoice, background: () => "BACKGROUND-MARKER" }, post, score);
    expect(parse.mock.calls[0]![0].system[0].text).toContain("BACKGROUND-MARKER");
  });
});
