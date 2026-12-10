import { describe, expect, it, vi } from "vitest";
import { openDb } from "../db.js";
import type { ApifyClient } from "../leads/apify.js";
import { memoryDeps } from "../test-helpers.js";
import { sampleVoice } from "./fixtures.js";
import { PROFILE_ACTOR } from "./linkedin-account.js";
import { handleProfileCommand } from "./refresh.js";
import { senderBackground, SenderStore } from "./store.js";

function setup(apifyResult: (actor: string) => unknown[] = (a) => (a === PROFILE_ACTOR ? [{ firstName: "Shivanshu" }] : [{ content: "a post" }])) {
  const { deps, db } = memoryDeps({ parsed_output: sampleVoice });
  const senders = new SenderStore(db);
  const apify = { runActor: vi.fn(async (actor: string) => apifyResult(actor)) } as unknown as ApifyClient;
  let notified: (t: string) => void = () => {};
  const nextNote = new Promise<string>((r) => (notified = r));
  const ctx = { apify, deps, senders, notify: async (t: string) => notified(t) };
  return { ctx, senders, nextNote };
}

describe("/profile", () => {
  it("without a link and nothing read yet, explains how to set one", async () => {
    const { ctx } = setup();
    expect(await handleProfileCommand(undefined, ctx)).toContain("No profile read yet");
  });

  it("rejects links that aren't LinkedIn profiles, without spending anything", async () => {
    const { ctx } = setup();
    expect(await handleProfileCommand("https://example.com/me", ctx)).toContain("doesn't look like a LinkedIn profile");
    expect(ctx.apify.runActor).not.toHaveBeenCalled();
  });

  it("reads the account, learns the voice, saves it as active, and reports back", async () => {
    const { ctx, senders, nextNote } = setup();
    const reply = await handleProfileCommand("linkedin.com/in/shivanshu", ctx);
    expect(reply).toContain("Reading the profile");

    const note = await nextNote;
    expect(note).toContain("👤 Shivanshu, Co-founder at Acceleret");
    expect(senders.active()).toMatchObject({ url: "https://www.linkedin.com/in/shivanshu/", voice: sampleVoice, postCount: 1 });
    expect(await handleProfileCommand(undefined, ctx)).toContain("Source: https://www.linkedin.com/in/shivanshu/");
  });

  it("reports a failure instead of going silent", async () => {
    const { ctx, nextNote } = setup(() => []);
    await handleProfileCommand("linkedin.com/in/ghost", ctx);
    expect(await nextNote).toMatch(/Couldn't read that profile: No public profile/);
  });
});

describe("SenderStore", () => {
  it("keeps every reading and treats the newest as active", () => {
    const s = new SenderStore(openDb(":memory:"));
    expect(s.active()).toBeUndefined();
    s.save({ url: "a", profileJson: "{}", posts: [] }, sampleVoice);
    s.save({ url: "b", profileJson: "{}", posts: ["x", "y"] }, { ...sampleVoice, name: "Other" });
    expect(s.active()).toMatchObject({ url: "b", postCount: 2, voice: { name: "Other" } });
  });
});

describe("senderBackground", () => {
  it("lists their roles and their own posts for the drafter", () => {
    const profile = JSON.stringify({
      experience: [
        { position: "Co-Founder", companyName: "Acceleret", duration: "4 mos" },
        { position: "Founder", companyName: "Techgeekz Services", duration: "5 yrs 11 mos", description: "Custom  software\nfor businesses" },
      ],
    });
    const text = senderBackground(profile, ["We built a members' portal for a travel community."]);
    expect(text).toContain("- Co-Founder at Acceleret (4 mos)");
    expect(text).toContain("- Founder at Techgeekz Services (5 yrs 11 mos): Custom software for businesses");
    expect(text).toContain("<post_1>\nWe built a members' portal for a travel community.\n</post_1>");
  });

  it("copes with a profile it can't parse", () => {
    expect(senderBackground("not json", [])).toContain("- (not listed)");
  });
});
