import { describe, expect, it } from "vitest";
import { cleanLinkedInUrl, isPersonUrl } from "./post.js";

describe("LinkedIn author links", () => {
  it("strips tracking params from profile and company links", () => {
    expect(cleanLinkedInUrl("https://www.linkedin.com/in/sam-sprunt-56050692?miniProfileUrn=urn%3Ali")).toBe("https://www.linkedin.com/in/sam-sprunt-56050692/");
    expect(cleanLinkedInUrl("https://www.linkedin.com/company/howtoaicom/posts")).toBe("https://www.linkedin.com/company/howtoaicom/");
    expect(cleanLinkedInUrl("https://evil.example/in/x")).toBeUndefined();
    expect(cleanLinkedInUrl(undefined)).toBeUndefined();
  });

  it("tells people apart from company pages", () => {
    expect(isPersonUrl("https://www.linkedin.com/in/sam/")).toBe(true);
    expect(isPersonUrl("https://www.linkedin.com/company/acme/")).toBe(false);
    expect(isPersonUrl(undefined)).toBe(false);
  });
});
