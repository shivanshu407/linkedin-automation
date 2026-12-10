import { describe, expect, it, vi } from "vitest";
import type { ApifyClient } from "../leads/apify.js";
import { normalizeProfileUrl, PROFILE_ACTOR, PROFILE_POSTS_ACTOR, readLinkedInAccount, slimProfile } from "./linkedin-account.js";

describe("normalizeProfileUrl", () => {
  it("accepts the usual shapes of a profile link and cleans them", () => {
    for (const raw of [
      "https://www.linkedin.com/in/jane-doe/",
      "linkedin.com/in/jane-doe",
      "http://in.linkedin.com/in/jane-doe?utm_source=share",
      "  www.linkedin.com/in/jane-doe#about ",
    ]) {
      expect(normalizeProfileUrl(raw)).toBe("https://www.linkedin.com/in/jane-doe/");
    }
  });

  it("rejects anything that isn't a personal profile", () => {
    expect(normalizeProfileUrl("https://www.linkedin.com/company/acceleret/")).toBeUndefined();
    expect(normalizeProfileUrl("https://evil.com/in/jane")).toBeUndefined();
    expect(normalizeProfileUrl("jane-doe")).toBeUndefined();
  });
});

describe("slimProfile", () => {
  it("drops images, ids and empty values but keeps what describes the person", () => {
    expect(
      slimProfile({
        id: "123",
        firstName: "Jane",
        profilePicture: { url: "x" },
        headline: "Co-founder",
        about: "",
        experience: [{ companyId: "9", title: "CTO", companyLogo: "x" }, {}],
        skills: [],
      }),
    ).toEqual({ firstName: "Jane", headline: "Co-founder", experience: [{ title: "CTO" }] });
  });
});

describe("readLinkedInAccount", () => {
  it("reads the public profile and the person's own posts without reposts", async () => {
    const runActor = vi.fn(async (actor: string) =>
      actor === PROFILE_ACTOR ? [{ firstName: "Jane", photo: "x" }] : [{ content: " First post " }, { content: "" }, { text: "Second" }],
    );
    const client = { runActor } as unknown as ApifyClient;

    const acc = await readLinkedInAccount(client, "https://www.linkedin.com/in/jane/", 30);

    expect(acc).toEqual({ url: "https://www.linkedin.com/in/jane/", profileJson: '{"firstName":"Jane"}', posts: ["First post", "Second"] });
    expect(runActor).toHaveBeenCalledWith(PROFILE_ACTOR, expect.objectContaining({ queries: ["https://www.linkedin.com/in/jane/"] }));
    expect(runActor).toHaveBeenCalledWith(PROFILE_POSTS_ACTOR, {
      targetUrls: ["https://www.linkedin.com/in/jane/"],
      maxPosts: 30,
      includeReposts: false,
      includeQuotePosts: true,
    });
  });

  it("fails clearly when the profile can't be found", async () => {
    const client = { runActor: vi.fn(async () => []) } as unknown as ApifyClient;
    await expect(readLinkedInAccount(client, "https://www.linkedin.com/in/ghost/")).rejects.toThrow(/No public profile/);
  });
});
