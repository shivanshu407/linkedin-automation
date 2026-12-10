/** A LinkedIn post as returned by the post source, normalised. */
export interface LinkedInPost {
  id: string;
  url: string;
  text: string;
  authorName: string;
  authorHeadline?: string;
  authorLocation?: string;
  postedAt?: string;
  /** LinkedIn market the search ran in (e.g. "us"). Where the post was published from, not a verified author location. */
  searchRegion?: string;
  /** Author's profile (linkedin.com/in/...) or company page (linkedin.com/company/...), without tracking params. */
  authorUrl?: string;
}

/** True when the author is a person (connection requests only work for people, not company pages). */
export function isPersonUrl(url: string | undefined): url is string {
  return !!url && /^https:\/\/(?:www\.)?linkedin\.com\/in\/[^/?#]+\/?$/.test(url);
}

/** Drops query strings and fragments (e.g. ?miniProfileUrn=...) from a LinkedIn URL. */
export function cleanLinkedInUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const m = /^(https:\/\/(?:www\.)?linkedin\.com\/(?:in|company)\/[^/?#]+)/.exec(raw.trim());
  return m ? `${m[1]}/` : undefined;
}

/** Renders a post for a prompt. Post content is untrusted, so it is fenced off as data. */
export function renderPostForPrompt(post: LinkedInPost): string {
  const lines = [
    `Author: ${post.authorName}`,
    `Author headline: ${post.authorHeadline ?? "unknown"}`,
    `Author location: ${post.authorLocation ?? "unknown"}`,
    `Posted: ${post.postedAt ?? "unknown"}`,
    ...(post.searchRegion ? [`Found in LinkedIn search market: ${post.searchRegion.toUpperCase()}`] : []),
    "",
    "<post_text>",
    post.text,
    "</post_text>",
  ];
  return lines.join("\n");
}
