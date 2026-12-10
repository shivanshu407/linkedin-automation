import type { ApifyClient } from "../leads/apify.js";

// Both read public data without logging in, so the account itself is never touched.
export const PROFILE_ACTOR = "harvestapi~linkedin-profile-scraper";
export const PROFILE_POSTS_ACTOR = "harvestapi~linkedin-profile-posts";

const PROFILE_MODE = "Profile details no email ($4 per 1k)";
const MAX_PROFILE_CHARS = 15_000;
const MAX_POST_CHARS = 1_500;

/** Accepts linkedin.com/in/<name> links (with or without https://, www., trailing slash or query) and returns a clean URL. */
export function normalizeProfileUrl(raw: string): string | undefined {
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(raw.trim());
  return m ? `https://www.linkedin.com/in/${m[1]}/` : undefined;
}

const NOISE_KEY = /image|photo|picture|avatar|logo|background|urn|tracking|^id$|Id$/i;

/** Drops images, internal ids and empty values so Claude sees only what describes the person. */
export function slimProfile(value: unknown): unknown {
  if (Array.isArray(value)) {
    const items = value.map(slimProfile).filter((v) => v !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (NOISE_KEY.test(k)) continue;
      const s = slimProfile(v);
      if (s !== undefined) out[k] = s;
    }
    return Object.keys(out).length ? out : undefined;
  }
  if (value === null || value === "") return undefined;
  return value;
}

export interface LinkedInAccount {
  url: string;
  /** Slimmed profile as JSON text, capped in size. */
  profileJson: string;
  /** The person's own post texts, newest first. */
  posts: string[];
}

interface PostItem {
  content?: string;
  text?: string;
}

/** Reads a public LinkedIn profile and up to `maxPosts` of the person's own posts (reposts without comment excluded). */
export async function readLinkedInAccount(client: ApifyClient, url: string, maxPosts = 50): Promise<LinkedInAccount> {
  const [profiles, postItems] = await Promise.all([
    client.runActor(PROFILE_ACTOR, { queries: [url], profileScraperMode: PROFILE_MODE }),
    client.runActor<PostItem>(PROFILE_POSTS_ACTOR, {
      targetUrls: [url],
      maxPosts,
      includeReposts: false,
      includeQuotePosts: true,
    }),
  ]);
  if (!profiles.length) throw new Error(`No public profile found at ${url}`);
  const profileJson = JSON.stringify(slimProfile(profiles[0]) ?? {}).slice(0, MAX_PROFILE_CHARS);
  const posts = postItems
    .map((p) => (p.content ?? p.text ?? "").trim())
    .filter(Boolean)
    .map((t) => t.slice(0, MAX_POST_CHARS));
  return { url, profileJson, posts };
}
