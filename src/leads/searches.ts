/**
 * LinkedIn search-bar queries. LinkedIn treats quotes loosely, so most results only share some words with
 * the query; relevance sorting (below) is what puts real matches first. The first five come from the
 * 2026-12-10 test. The others cover buyers asking for a team or soliciting proposals directly.
 * Results cover all of LinkedIn; clients outside India are picked by the Opus scorer, not by the search.
 */
export const DEFAULT_QUERIES = [
  // General developer requests, referrals and proposals
  '"looking for a freelance developer" OR "looking for a freelancer" NOT hiring',
  '"looking for a developer" NOT hiring NOT job',
  '"need a developer" NOT hiring NOT job',
  "looking for a developer to build our app",
  '"recommend a developer" OR "recommend an agency" OR "recommendations for a developer"',
  '"looking for a development partner" OR "looking for a web development agency" OR "looking for a software agency"',
  '("RFP" OR "inviting proposals") AND ("website redesign" OR "software development" OR "mobile app development")',
  '"need someone to build" OR "looking for someone to automate" OR "looking for someone to build an app"',
  '"looking for a software development company" OR "recommend a software development company"',
  '"seeking a technology partner" AND ("build" OR "develop") NOT equity',

  // Websites and redesigns
  '"looking for a web developer" AND ("project" OR "freelance")',
  '"need a new website" OR "need a website built"',
  '"looking for a web design agency" OR "recommend a web design agency"',
  '"looking for someone to redesign" AND ("website" OR "site")',
  '"need to rebuild our website" OR "looking for a website redesign"',
  '"seeking proposals" AND ("website development" OR "website redesign")',
  '"looking for a WordPress developer" OR "need a WordPress developer"',
  '"recommend a Webflow developer" OR "looking for a Webflow agency"',
  '"looking for a developer" AND ("landing page" OR "marketing website")',
  '"need help migrating" AND ("WordPress" OR "Webflow" OR "website")',

  // E-commerce and payments
  '"looking for a Shopify developer" OR "need a Shopify expert"',
  '"recommend a Shopify agency" OR "looking for a Shopify partner"',
  '"looking for someone to build" AND ("online store" OR "ecommerce site")',
  '"need help" AND ("Shopify migration" OR "migrate to Shopify")',
  '"looking for a WooCommerce developer" OR "need help with WooCommerce"',
  '"seeking an ecommerce agency" OR "looking for an e-commerce developer"',
  '"looking for a Magento developer" OR "need an Adobe Commerce partner"',
  '"need help integrating" AND ("Stripe" OR "payment gateway" OR "checkout")',
  '"looking for a developer" AND ("multi-vendor marketplace" OR "online marketplace")',
  '"RFP" AND ("ecommerce platform" OR "e-commerce website" OR "online store")',

  // Mobile apps and launches
  '"looking for an app developer" OR "recommend an app developer"',
  '"need a mobile app developer" OR "looking for a mobile app agency"',
  '"looking for an iOS developer" AND ("freelance" OR "project")',
  '"looking for an Android developer" AND ("contract" OR "freelance")',
  '"need a Flutter developer" OR "looking for a freelance Flutter developer"',
  '"looking for a React Native developer" AND ("project" OR "freelance")',
  '"need help" AND ("App Store submission" OR "App Store approval")',
  '"looking for someone to finish" AND ("mobile app" OR "iOS app" OR "Android app")',
  '"seeking a mobile app development partner" OR "recommend a mobile app development company"',
  '"who can build" AND ("an iOS app" OR "an Android app" OR "a cross-platform app")',

  // MVPs, SaaS and product development
  '"looking for someone to build my MVP" OR "need help building an MVP"',
  '"looking for an MVP development agency" OR "looking for an MVP developer"',
  '"looking for a developer" AND ("SaaS platform" OR "SaaS product") NOT equity',
  '"seeking a development team" AND ("prototype" OR "proof of concept")',
  '"looking for a technical partner" AND ("paid project" OR "fixed price")',
  '"looking for a web app developer" OR "need a custom web application"',
  '"looking for a Bubble developer" OR "need a no-code developer"',
  '"looking for a developer" AND ("Figma to" OR "turn my designs into")',
  '"looking for a team to build" AND ("platform" OR "web application")',
  '"need help" AND ("finish my MVP" OR "launch my SaaS" OR "complete my app")',

  // CRM, ERP and internal tools
  '"looking for a CRM developer" OR "need a custom CRM"',
  '"recommend a HubSpot partner" OR "looking for a HubSpot consultant"',
  '"seeking a Salesforce implementation partner" OR "need help with Salesforce integration"',
  '"looking for a Zoho expert" OR "need help setting up Zoho CRM"',
  '"looking for an ERP implementation partner" OR "seeking an ERP vendor"',
  '"looking for an Odoo developer" OR "need an Odoo partner"',
  '"need someone to build" AND ("internal tool" OR "admin dashboard")',
  '"looking for a developer" AND ("customer portal" OR "client portal")',
  '"need to replace" AND ("spreadsheets" OR "Excel") AND ("custom software" OR "web app")',
  '"inviting proposals" AND ("CRM implementation" OR "ERP system" OR "management information system")',

  // Workflow automation, APIs and reporting
  '"looking for an automation specialist" OR "recommend an automation agency"',
  '"need help automating" AND ("workflows" OR "business processes" OR "manual tasks")',
  '"looking for a Zapier expert" OR "need help with Zapier"',
  '"looking for an n8n developer" OR "need an n8n expert"',
  '"looking for a Make.com expert" OR "need help with Make.com"',
  '"looking for an API developer" OR "need help with API integration"',
  '"looking for someone to integrate" AND ("CRM" OR "ERP" OR "accounting software")',
  '"need help connecting" AND ("QuickBooks" OR "Xero" OR "Shopify")',
  '"looking for a Power BI consultant" OR "need a reporting dashboard"',
  '"need someone to automate" AND ("invoicing" OR "reporting" OR "lead management")',

  // AI features and document processing
  '"looking for an AI development partner" OR "recommend an AI agency"',
  '"need help building" AND ("AI agent" OR "AI assistant")',
  '"looking for a chatbot developer" OR "need a chatbot built"',
  '"looking for someone to build" AND ("voice agent" OR "AI receptionist")',
  '"seeking a vendor" AND ("conversational AI" OR "customer support automation")',
  '"need help integrating" AND ("OpenAI" OR "LLM" OR "generative AI")',
  '"looking for a developer" AND ("RAG system" OR "AI knowledge base")',
  '"looking for an AI automation expert" OR "need an AI automation specialist"',
  '"looking for a solution" AND ("invoice extraction" OR "document processing" OR "OCR integration")',
  '"RFP" AND ("AI chatbot" OR "AI implementation" OR "intelligent document processing")',

  // Industry-specific software requests
  '"looking for a developer" AND ("booking system" OR "reservation platform")',
  '"need a developer" AND ("patient portal" OR "healthcare app" OR "clinic management")',
  '"looking for a software partner" AND ("logistics" OR "fleet management" OR "dispatch")',
  '"seeking proposals" AND ("transport management system" OR "tracking platform")',
  '"looking for someone to build" AND ("real estate platform" OR "property management app")',
  '"need a developer" AND ("LMS" OR "learning platform" OR "education app")',
  '"looking for a developer" AND ("inventory management" OR "warehouse management")',
  '"looking for a team" AND ("travel portal" OR "hotel booking" OR "flight API")',
  '"looking for someone to build" AND ("fitness app" OR "coaching platform")',
  '"seeking a developer" AND ("membership portal" OR "donor management" OR "event registration")',

  // Subcontracting, maintenance and project rescue
  '"looking for a white label development partner" OR "need a white-label web development partner"',
  '"looking to outsource" AND ("web development" OR "app development")',
  '"seeking a subcontractor" AND ("software development" OR "web development")',
  '"looking for a development agency" AND ("overflow work" OR "agency partner")',
  '"looking for a developer to take over" OR "need someone to take over development"',
  '"need help fixing" AND ("my website" OR "our app" OR "checkout")',
  '"looking for a website maintenance partner" OR "need ongoing WordPress support"',
  '"seeking proposals" AND ("application maintenance" OR "legacy modernization")',
  '"looking for a developer" AND ("rescue a project" OR "finish an existing project")',
  '"looking for a partner" AND ("cloud migration" OR "application modernization")',
];

export const DISCOVERY_POSTS_PER_QUERY = 20;

export type SearchSort = "relevance" | "date";

export interface SearchConfig {
  queries: string[];
  maxPostsPerQuery: number;
  everyHours: number;
  /** "relevance" puts posts that actually match first; "date" returns the newest loose matches. */
  sortBy: SearchSort;
  /** Each search covers at least this many hours back, so relevance has a pool to rank. */
  lookbackHours: number;
  /** Stop searching once Apify's monthly usage is within this many dollars of the plan limit. */
  apifyReserveUsd: number;
}

function list(raw: string | undefined, fallback: string[]): string[] {
  const items = raw?.split("|").map((s) => s.trim()).filter(Boolean);
  return items?.length ? items : fallback;
}

function positive(raw: string | undefined, fallback: number, name: string): number {
  if (!raw?.trim()) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number, got "${raw}"`);
  return n;
}

function sort(raw: string | undefined): SearchSort {
  if (!raw?.trim()) return "relevance";
  if (raw === "relevance" || raw === "date") return raw;
  throw new Error(`SEARCH_SORT must be "relevance" or "date", got "${raw}"`);
}

/**
 * Every 30 minutes, sorted by relevance, top 100 posts per query from the posts published since the
 * previous run (a 30-minute lookback plus the scheduler's 5-minute overlap), so each post is paid for about
 * once. The user chose coverage over Apify cost on 2026-12-10 ("don't worry about apify credits at all",
 * "take top 100"). Separate 24-hour discovery runs use a smaller per-query limit.
 * Claude spend stays paced under the $160 cap. The Apify reserve
 * check stops searches cleanly when the plan's credit runs out. Lists in env are separated by "|".
 */
export function loadSearchConfig(env: NodeJS.ProcessEnv = process.env): SearchConfig {
  return {
    queries: list(env.SEARCH_QUERIES, DEFAULT_QUERIES),
    maxPostsPerQuery: Math.round(positive(env.SEARCH_POSTS_PER_QUERY, 100, "SEARCH_POSTS_PER_QUERY")),
    everyHours: positive(env.SEARCH_EVERY_HOURS, 0.5, "SEARCH_EVERY_HOURS"),
    sortBy: sort(env.SEARCH_SORT?.trim()),
    lookbackHours: positive(env.SEARCH_LOOKBACK_HOURS, 0.5, "SEARCH_LOOKBACK_HOURS"),
    apifyReserveUsd: positive(env.APIFY_RESERVE_USD, 0.25, "APIFY_RESERVE_USD"),
  };
}
