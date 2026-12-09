/** A LinkedIn post as returned by the post source, normalised. */
export interface LinkedInPost {
  id: string;
  url: string;
  text: string;
  authorName: string;
  authorHeadline?: string;
  authorLocation?: string;
  postedAt?: string;
}

/** Renders a post for a prompt. Post content is untrusted, so it is fenced off as data. */
export function renderPostForPrompt(post: LinkedInPost): string {
  const lines = [
    `Author: ${post.authorName}`,
    `Author headline: ${post.authorHeadline ?? "unknown"}`,
    `Author location: ${post.authorLocation ?? "unknown"}`,
    `Posted: ${post.postedAt ?? "unknown"}`,
    "",
    "<post_text>",
    post.text,
    "</post_text>",
  ];
  return lines.join("\n");
}
