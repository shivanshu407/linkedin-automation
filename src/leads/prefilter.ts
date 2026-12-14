import type { LinkedInPost } from "./post.js";

// Free first pass, before any paid model sees a post. It only throws away what is obviously not a buyer:
// job ads, people looking for work, and recruiters. Anything unclear passes on to the Haiku gate.

const JOB_AD =
  /\b(we'?re hiring|we are hiring|now hiring|immediate hiring|job (?:description|opening|title)|apply (?:now|here|via)|send (?:your )?(?:cv|resume)|w2|c2c|corp[- ]to[- ]corp|visa sponsorship|full[- ]time (?:role|position)|join (?:our|my) team)\b/i;
const JOB_SEEKER =
  /\b(open ?to ?work|#opentowork|(?:looking for|seeking) (?:my next|a new|new) (?:role|job|opportunit\w*|position)|i am a (?:fresher|developer looking)|seeking (?:a )?(?:job|role|internship)|immediate joiner|notice period)\b/i;
const RECRUITER_HEADLINE = /\b(recruit\w*|talent acquisition|hr (?:executive|manager)|human resources|staffing|hiring manager)\b/i;
const BUYER_SIGNAL =
  /\b(looking for|need(?:s|ed)?|seeking|searching for|in need of|recommend\w*|anyone know|know someone who can|who can (?:build|help)|help (?:me |us )?build|want(?:ed)? (?:someone|a developer|an agency)|hire (?:a|an) (?:developer|agency|freelancer|team)|rfp|rfq|(?:inviting|request for|submit) (?:proposals?|quotes?|quotations?|bids)|outsource)\b/i;
const SOFTWARE = /\b(developers?|development|software|websites?|apps?|crm|shopify|wordpress|automation|integration|e-?commerce)\b/i;
const PROJECT_TERMS = /\b(freelancers?|freelance|project|agency|outsourc\w*)\b/i;
const PROJECT_PAYMENT = /\bfixed[- ](?:price|cost|fee)\b|\bbudget\b.{0,25}?(?:[$£€]|USD|GBP|EUR|CAD|AUD)\s*\d/i;
const PROJECT_INTENT = /\b(looking to hire|paid project|fixed[- ]price|have a budget)\b/i;
const DIGITAL_SCOPE = /\b(saas|mvp|prototype|dashboard|database|webflow)\b/i;
const FIRST_PERSON = /\b(we|our|us|my|I)\b/i;
const FRICTION =
  /\b(outgrown|outgrew|moving away from|still (?:using|running|manually|managing)|spend(?:s|ing)? hours|wasting time|drowning in|trying to automate|struggling (?:to|with)|losing leads|can(?:not|'t) keep up|not syncing|don't talk to each other|looking to replace|comparing (?:options|ways)|better way to|manual data entry|double entry)\b/i;
const BUSINESS_TOOLS =
  /\b(excel|spreadsheets?|google sheets|crm|erp|whatsapp|quickbooks|hubspot|software|databases?|systems?|tools|platforms?|forms|customer portal)\b/i;
const WORKFLOW =
  /\b(invoic\w*|orders?|stock|leads?|reminders|reconcil\w*|data|reports?|approvals?|signatures|records|reporting|support (?:tickets|backlog)|paperwork|process(?:es)?|onboarding|timesheets?|job costs|deliveries|enquiries|equipment|renewals|bookings?|fulfil{1,2}ment|(?:appointment|quote) requests|inventory|calendar|documents|technicians|membership management|field service)\b/i;
const VENDOR_PITCH = /\b(book (?:a |your )?demo|start your free trial|our (?:platform|software) helps)\b/i;

// A specific bottleneck can be worth reviewing before the author asks for a developer.
function hasBusinessProblem(text: string): boolean {
  if (!FIRST_PERSON.test(text) || VENDOR_PITCH.test(text)) return false;
  return (FRICTION.test(text) && (BUSINESS_TOOLS.test(text) || WORKFLOW.test(text))) ||
    /\bour developer (?:disappeared|left mid-project|stopped responding|went missing|abandoned the project)\b/i.test(text);
}

/** After the free checks, give concrete paid projects a full assessment even if a third party posted them. */
export function hasProjectBudget(text: string): boolean {
  return SOFTWARE.test(text) && PROJECT_TERMS.test(text) && PROJECT_PAYMENT.test(text);
}

export type PrefilterResult = { pass: true } | { pass: false; reason: "too_short" | "job_ad" | "job_seeker" | "recruiter" | "no_buyer_signal" };

export function prefilter(post: LinkedInPost): PrefilterResult {
  const text = post.text.normalize("NFKC").replace(/’/g, "'").replace(/\s+/g, " ").trim();
  const problem = hasBusinessProblem(text);
  const project = PROJECT_INTENT.test(text) && (SOFTWARE.test(text) || DIGITAL_SCOPE.test(text));
  if (text.length < 40 && !SOFTWARE.test(text) && !project && !problem) return { pass: false, reason: "too_short" };
  if (JOB_SEEKER.test(text)) return { pass: false, reason: "job_seeker" };
  const employmentText = text.replace(/\b(?:not (?:a )?|no )full[- ]time (?:role|position)\b/gi, "");
  // A tag alone is common on real project requests. Leave explicit buyer signals for Haiku.
  const buyer = BUYER_SIGNAL.test(text);
  if (JOB_AD.test(employmentText) || (/#hiring\b/i.test(text) && !buyer && !project)) return { pass: false, reason: "job_ad" };
  if (post.authorHeadline && RECRUITER_HEADLINE.test(post.authorHeadline)) return { pass: false, reason: "recruiter" };
  if (!buyer && !project && !problem) return { pass: false, reason: "no_buyer_signal" };
  return { pass: true };
}
