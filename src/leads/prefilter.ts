import type { LinkedInPost } from "./post.js";

// Free first pass, before any paid model sees a post. It only throws away what is obviously not a buyer:
// job ads, people looking for work, and recruiters. Anything unclear passes on to the Haiku gate.

const JOB_AD =
  /\b(we'?re hiring|we are hiring|now hiring|immediate hiring|#hiring|job (?:description|opening|title)|apply (?:now|here|via)|send (?:your )?(?:cv|resume)|w2|c2c|corp[- ]to[- ]corp|visa sponsorship|full[- ]time (?:role|position)|join (?:our|my) team)\b/i;
const JOB_SEEKER =
  /\b(open ?to ?work|#opentowork|(?:looking for|seeking) (?:my next|a new|new) (?:role|job|opportunit\w*|position)|i am a (?:fresher|developer looking)|seeking (?:a )?(?:job|role|internship)|immediate joiner|notice period)\b/i;
const RECRUITER_HEADLINE = /\b(recruit\w*|talent acquisition|hr (?:executive|manager)|human resources|staffing|hiring manager)\b/i;
const BUYER_SIGNAL =
  /\b(looking for|need(?:s|ed)?|seeking|searching for|in need of|recommend\w*|anyone know|who can (?:build|help)|help (?:me |us )?build|want(?:ed)? (?:someone|a developer|an agency)|hire (?:a|an) (?:developer|agency|freelancer|team)|rfp|rfq|(?:inviting|request for|submit) (?:proposals?|quotes?)|outsource)\b/i;
const SOFTWARE = /\b(developers?|development|software|websites?|apps?|crm|shopify|wordpress|automation|integration|e-?commerce)\b/i;
const PROJECT_TERMS = /\b(freelancers?|freelance|project|agency|outsourc\w*)\b/i;
const PROJECT_PAYMENT = /\bfixed[- ](?:price|cost|fee)\b|\bbudget\b.{0,25}?(?:[$£€]|USD|GBP|EUR|CAD|AUD)\s*\d/i;

/** After the free checks, give concrete paid projects a full assessment even if a third party posted them. */
export function hasProjectBudget(text: string): boolean {
  return SOFTWARE.test(text) && PROJECT_TERMS.test(text) && PROJECT_PAYMENT.test(text);
}

export type PrefilterResult = { pass: true } | { pass: false; reason: "too_short" | "job_ad" | "job_seeker" | "recruiter" | "no_buyer_signal" };

export function prefilter(post: LinkedInPost): PrefilterResult {
  const text = post.text.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (text.length < 40 && !SOFTWARE.test(text)) return { pass: false, reason: "too_short" };
  if (JOB_SEEKER.test(text)) return { pass: false, reason: "job_seeker" };
  const employmentText = text.replace(/\b(?:not (?:a )?|no )full[- ]time (?:role|position)\b/gi, "");
  if (JOB_AD.test(employmentText)) return { pass: false, reason: "job_ad" };
  if (post.authorHeadline && RECRUITER_HEADLINE.test(post.authorHeadline)) return { pass: false, reason: "recruiter" };
  if (!BUYER_SIGNAL.test(text)) return { pass: false, reason: "no_buyer_signal" };
  return { pass: true };
}
