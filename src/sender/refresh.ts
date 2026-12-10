import { buildVoiceProfile, voiceSummary } from "../claude/voice.js";
import type { ClaudeDeps } from "../claude/structured-call.js";
import type { ApifyClient } from "../leads/apify.js";
import { normalizeProfileUrl, readLinkedInAccount } from "./linkedin-account.js";
import type { SenderStore } from "./store.js";

/**
 * Handles /profile. With a link: reads the account in the background and reports back through `notify`.
 * Without one: describes the voice drafts currently use. Returns the immediate reply.
 */
export async function handleProfileCommand(
  link: string | undefined,
  ctx: { apify: ApifyClient; deps: ClaudeDeps; senders: SenderStore; notify: (text: string) => Promise<void> },
): Promise<string> {
  if (!link) {
    const current = ctx.senders.active();
    return current
      ? `${voiceSummary(current.voice, current.postCount)}\n\nSource: ${current.url}`
      : "No profile read yet, so drafts use a generic founder voice. Send /profile followed by a linkedin.com/in/... link.";
  }
  const url = normalizeProfileUrl(link);
  if (!url) return "That doesn't look like a LinkedIn profile link. It should look like linkedin.com/in/your-name";
  void (async () => {
    try {
      const account = await readLinkedInAccount(ctx.apify, url);
      const voice = await buildVoiceProfile(ctx.deps, account);
      ctx.senders.save(account, voice);
      await ctx.notify(voiceSummary(voice, account.posts.length));
    } catch (err) {
      console.error("profile read failed:", err);
      await ctx.notify(`⚠️ Couldn't read that profile: ${err instanceof Error ? err.message : String(err)}`);
    }
  })();
  return "📖 Reading the profile and its posts. This takes a minute or two; I'll message you what I learned.";
}
