import type { InlineButton } from "./api.js";
import type { Lead } from "../leads/store.js";

const CATEGORY_LABEL: Record<string, string> = {
  crm_or_internal_tool: "CRM / internal tool",
  mobile_app: "Mobile app",
  website_or_web_app: "Website / web app",
  automation_or_integration: "Automation / integration",
  ai_feature: "AI feature",
  ecommerce: "E-commerce",
  other_software: "Software",
  not_software: "Not software",
};

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 🇺🇸 from "US"; a globe when the country is unknown. */
export function flag(countryCode: string): string {
  const cc = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return "🌐";
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const SNIPPET_CHARS = 600;

/** The review card for a lead: who, what, why, and the current draft. HTML formatted. */
export function leadCardText(lead: Lead, note?: string): string {
  const s = lead.score;
  const country = /^[A-Z]{2}$/i.test(s.client_country) ? s.client_country.toUpperCase() : "Country unknown";
  const snippet =
    lead.post.text.length > SNIPPET_CHARS ? `${lead.post.text.slice(0, SNIPPET_CHARS).trimEnd()}…` : lead.post.text;
  const who = [lead.post.authorName, lead.post.authorHeadline].filter(Boolean).join(" · ");
  const lines = [
    `<b>${flag(s.client_country)} ${escapeHtml(country)} · ${s.fit_score}/10 · ${escapeHtml(CATEGORY_LABEL[s.category] ?? s.category)}</b>`,
    `<i>${escapeHtml(who)}</i>`,
    "",
    `<blockquote>${escapeHtml(snippet)}</blockquote>`,
    `<b>Why:</b> ${escapeHtml(s.reason)}`,
    "",
    `<b>Comment</b>${lead.draft.version > 1 ? ` (v${lead.draft.version})` : ""}`,
    escapeHtml(lead.draft.comment),
    "",
    "<b>DM</b>",
    escapeHtml(lead.draft.dm),
    "",
    `<a href="${escapeHtml(lead.post.url)}">Open post</a>`,
  ];
  if (note) lines.push("", note);
  return lines.join("\n");
}

export function leadButtons(leadId: number): InlineButton[][] {
  return [
    [
      { text: "✅ Approve", callback_data: `a:${leadId}` },
      { text: "🚫 Don't respond", callback_data: `s:${leadId}` },
      { text: "✏️ Edit", callback_data: `e:${leadId}` },
    ],
  ];
}

export type CardAction = "approve" | "skip" | "edit";

export function parseCallback(data: string | undefined): { action: CardAction; leadId: number } | undefined {
  const m = /^([ase]):(\d+)$/.exec(data ?? "");
  if (!m) return undefined;
  const action = ({ a: "approve", s: "skip", e: "edit" } as const)[m[1] as "a" | "s" | "e"];
  return { action, leadId: Number(m[2]) };
}
