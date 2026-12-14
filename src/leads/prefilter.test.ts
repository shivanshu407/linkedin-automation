import { describe, expect, it } from "vitest";
import type { LinkedInPost } from "./post.js";
import { prefilter } from "./prefilter.js";

const p = (text: string, authorHeadline?: string): LinkedInPost => ({ id: "x", url: "u", text, authorName: "a", authorHeadline });

describe("prefilter", () => {
  it.each([
    "We’ve outgrown Excel and are comparing ways to track orders.",
    "Our CRM is not syncing.",
    "My team spends half the week on manual data entry for invoices.",
    "We're still managing our entire business through spreadsheets.",
    "Our developer stopped responding three weeks before launch.",
    "Inviting bids for the new student information system.",
    "Does anybody know someone who can create a booking system for our hotel?",
  ])("passes a relevant problem or procurement request to the gate: %s", (text) => {
    expect(prefilter(p(text))).toEqual({ pass: true });
  });

  it.each([
    "We are struggling with finding time to relax after work.",
    "Our team has shared five Excel shortcuts for tracking orders.",
    "Many companies have outgrown Excel and are now using a CRM.",
    "Drowning in spreadsheets? Our platform helps your team. Book a demo.",
  ])("ignores generic complaints, tutorials and vendor pitches: %s", (text) => {
    expect(prefilter(p(text))).toEqual({ pass: false, reason: "no_buyer_signal" });
  });

  it("retains employment and recruiter exclusions even when a business problem matches", () => {
    const problem = "Our operations team is spending hours reconciling invoices.";
    expect(prefilter(p(problem + " We are hiring a clerk."))).toEqual({ pass: false, reason: "job_ad" });
    expect(prefilter(p(problem + " We’re hiring a clerk."))).toEqual({ pass: false, reason: "job_ad" });
    expect(prefilter(p("#Hiring a clerk. " + problem))).toEqual({ pass: false, reason: "job_ad" });
    expect(prefilter(p(problem + " I'm open to work."))).toEqual({ pass: false, reason: "job_seeker" });
    expect(prefilter(p(problem, "IT Recruiter"))).toEqual({ pass: false, reason: "recruiter" });
  });

  it("understands an explicit exclusion of a full-time role", () => {
    const request = "Looking for a freelance developer for a fixed-price app project, not a full-time position.";
    expect(prefilter(p(request))).toEqual({ pass: true });
    expect(prefilter(p(request + " Apply now for a full-time role."))).toMatchObject({ pass: false, reason: "job_ad" });
  });

  it("passes freelance projects with experience requirements while still blocking employment ads", () => {
    const project = "Seeking freelancers with 4 years of experience to build a cookbook website. Budget $1,500.";
    expect(prefilter(p(project))).toEqual({ pass: true });
    expect(prefilter(p("#Hiring " + project))).toEqual({ pass: true });
    expect(prefilter(p("Full-time position. " + project))).toMatchObject({ pass: false, reason: "job_ad" });
  });

  it("does not let a hiring hashtag hide a buyer asking for a project without a numeric budget", () => {
    expect(prefilter(p("Looking for a freelancer to build a paid web project for our business. #Hiring"))).toEqual({ pass: true });
    expect(prefilter(p("#Hiring a full-time position. Looking for a developer for our team."))).toMatchObject({reason:"job_ad"});
  });

  it("keeps concise, specific project requests for the buyer check", () => {
    for (const text of ["Need a web developer", "Website redesign RFP", "Any Shopify agency recommendations?", "Who can build an app?"]) {
      expect(prefilter(p(text))).toEqual({ pass: true });
    }
    expect(prefilter(p("Looking For Freelancer"))).toEqual({ pass: false, reason: "too_short" });
  });

  it("recognizes procurement and outsourcing language", () => {
    expect(prefilter(p("Inviting proposals for the redesign of our booking portal in London."))).toEqual({ pass: true });
    expect(prefilter(p("We want to outsource our mobile app development to a small team."))).toEqual({ pass: true });
  });

  it("requires a digital scope for payment signals that lack an explicit request", () => {
    expect(prefilter(p("Paid project for a custom dashboard"))).toEqual({ pass: true });
    expect(prefilter(p("Looking to hire a Shopify Plus agency"))).toEqual({ pass: true });
    expect(prefilter(p("We have a budget for our new staff canteen and meeting space."))).toMatchObject({ pass: false });
  });

  it("does not treat someone actively looking for an agency as a job seeker", () => {
    expect(prefilter(p("We are actively looking for a development partner to rebuild our CRM."))).toEqual({ pass: true });
    expect(prefilter(p("Actively seeking a new position as a software developer in Toronto."))).toMatchObject({ pass: false });
  });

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
