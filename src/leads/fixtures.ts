import type { PostScore } from "../claude/scorer.js";
import type { LinkedInPost } from "./post.js";

/** Shared sample data for tests. */
export const samplePost: LinkedInPost = {
  id: "urn:li:activity:1",
  url: "https://www.linkedin.com/feed/update/urn:li:activity:1",
  text: "We need a booking app for our 3 clinics in Austin.",
  authorName: "Sam Lee",
  authorHeadline: "Owner, Lee Clinics",
};

export const sampleScore: PostScore = {
  is_requirement: true,
  poster_type: "direct_client",
  category: "mobile_app",
  client_country: "US",
  country_confidence: "high",
  outside_india: true,
  fit_score: 9,
  reason: "US clinic group wants a booking app.",
};
