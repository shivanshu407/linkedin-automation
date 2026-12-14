import type { InlineButton } from "./api.js";
import type { Lead, Prospect, ReviewItem } from "../leads/store.js";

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

function excerpt(value: string, limit: number): string {
  const chars = Array.from(value.replace(/\s+/g, " ").trim());
  return escapeHtml(chars.length > limit ? chars.slice(0, limit).join("") + "…" : chars.join(""));
}

export function prospectList(items: Prospect[]): string {
  if (!items.length) return "No additional project requests from the past 72 hours.";
  const lines = ["<b>Possible projects · past 72 hours</b>", "Open each post to check the client and scope. These projects aren't queued."];
  for (const [index, item] of items.entries()) {
    const { text, url, postedAt, score } = item;
    const date = new Date(postedAt).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
    const prefix = `${index + 1}. <a href="${escapeHtml(url)}">`;
    if (!score) {
      lines.push("", `${prefix}Potential opportunity</a> · ${date}`, excerpt(text, 160), `<i>${excerpt(item.reason, 240)}</i>`);
      continue;
    }
    const source = score.poster_type === "direct_client" ? "Client" : score.poster_type === "agency_partner" ? "Agency" : "Third party";
    const country = /^[a-z]{2}$/i.test(score.client_country) ? score.client_country.toUpperCase() : "Country unknown";
    lines.push(
      "",
      `${prefix}${CATEGORY_LABEL[score.category]}</a> · ${date} · ${country}`,
      `${source} · ${score.fit_score}/10 · ${excerpt(text, 160)}`,
      `<i>${excerpt(score.reason, 240)}</i>`,
    );
  }
  return lines.join("\n");
}

export function prospectButtons(items: ReviewItem[], more: boolean): InlineButton[][] {
  const rows = items.map(({ reviewId, requested }, index) => {
    const label = requested ? "Resume draft" : "Promote to Lead";
    const row = [{ text: `${index + 1} · ${label}`, callback_data: `promote:${reviewId}` }];
    if (!requested) row.push({ text: `${index + 1} · Dismiss`, callback_data: `dismiss:${reviewId}` });
    return row;
  });
  if (more) rows.push([{ text: "Next →", callback_data: `more:${items.at(-1)!.reviewId}` }]);
  return rows;
}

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
