import { describe, expect, it } from "vitest";
import type { LinkedInPost } from "../leads/post.js";
import { fakeClient, memoryCap } from "../test-helpers.js";
import { qualifies, scorePost, type PostScore } from "./scorer.js";

const post: LinkedInPost = {
  id: "p1",
  url: "https://www.linkedin.com/feed/update/urn:li:activity:1",
  text: "Looking for a team to build a customer portal for our Austin clinic. Budget $15k.",
  authorName: "Sam Lee",
  authorLocation: "Austin, Texas, United States",
};

const strongLead: PostScore = {
  is_requirement: true,
  poster_type: "direct_client",
  category: "website_or_web_app",
  client_country: "US",
  country_confidence: "high",
  outside_india: true,
  fit_score: 9,
  reason: "Scoped, budgeted portal build for a US clinic.",
};

describe("qualifies", () => {
  it("accepts a clear paid requirement from a client outside India", () => {
    expect(qualifies(strongLead)).toBe(true);
  });

  it("accepts an agency outsourcing the work", () => {
    expect(qualifies({ ...strongLead, poster_type: "agency_partner" })).toBe(true);
  });

  it("rejects a client in India however good the fit", () => {
    expect(qualifies({ ...strongLead, outside_india: false, client_country: "IN" })).toBe(false);
  });

  it("rejects recruiters, job seekers and vendors", () => {
    expect(qualifies({ ...strongLead, poster_type: "recruiter_or_job_seeker" })).toBe(false);
    expect(qualifies({ ...strongLead, poster_type: "vendor_pitching" })).toBe(false);
  });

  it("rejects posts below the fit threshold", () => {
    expect(qualifies({ ...strongLead, fit_score: 6 })).toBe(false);
    expect(qualifies({ ...strongLead, fit_score: 6 }, 6)).toBe(true);
  });

  it("rejects posts that are not real requirements", () => {
    expect(qualifies({ ...strongLead, is_requirement: false })).toBe(false);
  });
});

describe("scorePost", () => {
  it("sends the post fenced as untrusted data at low effort", async () => {
    const { cap } = memoryCap();
    const { client, parse } = fakeClient({ parsed_output: strongLead });
    await scorePost(client, cap, post);
    const params = parse.mock.calls[0]![0];
    expect(params.messages[0].content).toContain(`<post_text>\n${post.text}\n</post_text>`);
    expect(params.messages[0].content).toContain("Austin, Texas, United States");
    expect(params.output_config.effort).toBe("low");
  });

  it("clamps an out-of-range fit score to 0-10", async () => {
    const { cap } = memoryCap();
    const { client } = fakeClient({ parsed_output: { ...strongLead, fit_score: 14 } });
    await expect(scorePost(client, cap, post)).resolves.toMatchObject({ fit_score: 10 });
  });
});
