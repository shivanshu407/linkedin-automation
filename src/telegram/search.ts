import type { AppState } from "../db.js";
import { DISCOVERY_POSTS_PER_QUERY } from "../leads/searches.js";
import { runCycle, summaryText, type CycleContext, type CycleSummary } from "../pipeline.js";
import type { SearchTrigger } from "../scheduler.js";

const REPORT = "last_search_report";
const ALERT = "last_search_alert";

export function searchStatus(state: AppState, running: boolean): string {
  const last = state.get(REPORT) ?? "No search report yet.";
  return running ? `Search in progress.\n${last}` : last;
}

/** Lead cards go directly to the sink. Only manual searches get a routine summary. */
export async function runSearch(ctx: CycleContext, state: AppState, trigger: SearchTrigger): Promise<void> {
  const discovery = trigger === "discovery";
  const search = discovery
    ? { ...ctx.search, maxPostsPerQuery: Math.min(DISCOVERY_POSTS_PER_QUERY, ctx.search.maxPostsPerQuery) }
    : ctx.search;
  let summary: CycleSummary | undefined;
  try {
    summary = await runCycle({ ...ctx, search });
    console.log("cycle done:", trigger, summary);
  } catch (err) {
    console.error("search failed:", trigger, err);
  }

  const time = (ctx.now?.() ?? new Date()).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const label = discovery ? "24-hour search" : "Search";
  const failure = "⚠️ LinkedIn search failed. Check the bot logs. The next scheduled search will retry.";
  const report = summary ? summaryText(summary) : failure;
  state.set(REPORT, `${label} · ${time} IST\n${report}`);

  // Group changing spend figures and failure counts into a single incident until a healthy run.
  const issue = !summary ? "search" : summary.stopped?.split(" (")[0] || (summary.failed ? "processing" : "");
  if (trigger === "manual") {
    await ctx.sink.notify(report);
  } else if (issue && issue !== state.get(ALERT)) {
    const warning = summary?.stopped
      ? `⚠️ Search stopped early: ${summary.stopped}. Check /status for details.`
      : summary ? "⚠️ Some posts could not be processed. Check /status and the bot logs." : failure;
    await ctx.sink.notify(warning);
  }
  state.set(ALERT, issue);
}
