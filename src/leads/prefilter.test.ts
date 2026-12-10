import { describe, expect, it } from "vitest";
import type { LinkedInPost } from "./post.js";
import { prefilter } from "./prefilter.js";

const p = (text: string, authorHeadline?: string): LinkedInPost => ({ id: "x", url: "u", text, authorName: "a", authorHeadline });

describe("prefilter", () => {
  it("passes posts where someone wants something built", () => {
    expect(prefilter(p("We're a 3-clinic group in Austin looking for a developer to build our booking app."))).toEqual({ pass: true });
    expect(prefilter(p("Can anyone recommend a dev agency for a Shopify-to-Xero integration? UK based."))).toEqual({ pass: true });
    expect(prefilter(p("I need someone to build a simple CRM for my real-estate team, budget $10k."))).toEqual({ pass: true });
  });

  it("drops job ads", () => {
    expect(prefilter(p("📢 Immediate Hiring – Java Developer, W2 contract, 5+ years of experience, Location: USA"))).toEqual({ pass: false, reason: "job_ad" });
    expect(prefilter(p("We are hiring a React developer to join our team in Pune. Apply now via the link."))).toEqual({ pass: false, reason: "job_ad" });
  });

  it("drops people looking for work", () => {
    expect(prefilter(p("I'm #OpenToWork and looking for my next role as a software engineer in Canada."))).toEqual({ pass: false, reason: "job_seeker" });
    expect(prefilter(p("Fresher here, actively looking for developer opportunities, immediate joiner."))).toEqual({ pass: false, reason: "job_seeker" });
  });

  it("drops recruiters by headline", () => {
    expect(prefilter(p("Looking for a developer who knows Pega for a client in Berlin.", "Talent Acquisition Specialist"))).toEqual({
      pass: false,
      reason: "recruiter",
    });
  });

  it("drops posts with no sign anyone wants to buy anything", () => {
    expect(prefilter(p("AI can generate code. But building a successful software product takes more than generating code."))).toEqual({
      pass: false,
      reason: "no_buyer_signal",
    });
    expect(prefilter(p("Need dev?"))).toEqual({ pass: false, reason: "too_short" });
  });
});
