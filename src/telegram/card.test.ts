import { describe, expect, it } from "vitest";
import { sampleScore, samplePost } from "../leads/fixtures.js";
import type { Lead } from "../leads/store.js";
import { escapeHtml, flag, leadButtons, leadCardText, parseCallback, prospectList } from "./card.js";

const lead: Lead = {
  id: 7,
  post: samplePost,
  score: sampleScore,
  status: "pending",
  tgMessageId: null,
  draft: { version: 1, comment: "Will patients book across all 3 clinics?", dm: "Hi Sam, ..." },
};

describe("lead card", () => {
  it("shows country, fit, category, the post, the reason and both drafts", () => {
    const text = leadCardText(lead);
    expect(text).toContain("🇺🇸 US · 9/10 · Mobile app");
    expect(text).toContain(samplePost.text);
    expect(text).toContain("US clinic group wants a booking app.");
    expect(text).toContain("Will patients book across all 3 clinics?");
    expect(text).toContain("Hi Sam, ...");
    expect(text).toContain(`href="${samplePost.url}"`);
  });

  it("escapes HTML in untrusted post text", () => {
    const text = leadCardText({ ...lead, post: { ...samplePost, text: "<b>hi</b> & bye" } });
    expect(text).toContain("&lt;b&gt;hi&lt;/b&gt; &amp; bye");
    expect(escapeHtml("a<b>&")).toBe("a&lt;b&gt;&amp;");
  });

  it("shortens very long posts", () => {
    const text = leadCardText({ ...lead, post: { ...samplePost, text: "x".repeat(2000) } });
    expect(text).toContain("x".repeat(600) + "…");
    expect(text).not.toContain("x".repeat(601));
  });

  it("labels revised drafts with their version", () => {
    expect(leadCardText({ ...lead, draft: { ...lead.draft, version: 3 } })).toContain("<b>Comment</b> (v3)");
  });

  it("uses a globe when the country is unknown", () => {
    expect(flag("unknown")).toBe("🌐");
    expect(flag("gb")).toBe("🇬🇧");
    expect(leadCardText({ ...lead, score: { ...sampleScore, client_country: "unknown" } })).toContain("🌐 Country unknown");
  });
});

describe("prospects", () => {
  it("labels indirect and uncertain leads and safely shortens the post and reason", () => {
    const text = prospectList([{
      text: "<website> & " + "x".repeat(2000),
      postedAt: "2026-12-12T20:00:00Z",
      url: samplePost.url,
      score: { ...sampleScore, poster_type: "other", client_country: "unknown", reason: "y".repeat(2000) },
    }]);
    expect(text).toContain("Third party");
    expect(text).toContain("13 Dec · Country unknown");
    expect(text).toContain("&lt;website&gt; &amp;");
    expect(text).toContain("y".repeat(240) + "…");
    expect(text.length).toBeLessThan(800);
  });
});

describe("buttons", () => {
  it("round-trips approve, skip and edit through callback data", () => {
    const [row] = leadButtons(7);
    expect(row!.map((b) => parseCallback(b.callback_data))).toEqual([
      { action: "approve", leadId: 7 },
      { action: "skip", leadId: 7 },
      { action: "edit", leadId: 7 },
    ]);
    expect(parseCallback("x:7")).toBeUndefined();
    expect(parseCallback(undefined)).toBeUndefined();
  });
});
