# Sender voice: drafts written as the person who sends them

## What it does
`/profile <linkedin.com/in/... link>` in Telegram reads that person's public LinkedIn profile and up to 50 of their own posts through Apify. Claude turns them into a voice profile with these fields:
- name, role, company, location and a short summary;
- expertise;
- tone;
- concrete writing habits;
- phrases they use;
- what sounds unlike them;
- up to 5 lines quoted exactly from their posts.

From then on, every draft and rewrite is written as that person, in their voice. `/profile` alone shows the voice currently in use. The user asked for this on 2026-12-09 so replies don't read as AI; the sending account switches on 2026-12-10.

Only **public** data is read, without logging in, so the account itself is never touched. DMs, connections and private activity are out of reach and are deliberately not attempted: reading them would mean automating the logged-in account.

## How it is structured
- `src/sender/linkedin-account.ts`:
  - `normalizeProfileUrl()` validates profile links.
  - `slimProfile()` strips images, ids and empty values.
  - `readLinkedInAccount()` runs `harvestapi~linkedin-profile-scraper` (no-email mode, about $0.004) and `harvestapi~linkedin-profile-posts` (own posts and quote posts, no plain reposts; about $0.002 a post), in parallel.
- `src/claude/voice.ts`: `buildVoiceProfile()` (purpose `voice_profile`, effort high), `renderVoiceForPrompt()` and `voiceSummary()` (the Telegram reply).
- `src/sender/store.ts`: the `SenderStore` over the `sender_profiles` table. Every reading is kept; the newest is active.
- `src/sender/refresh.ts`: `handleProfileCommand()` replies at once, works in the background and reports back through `notify`.
- `src/claude/drafter.ts`: `drafterSystem(voice?)`. `ClaudeDeps.voice` (wired in `createApp`) supplies the active voice to `draftReply` and `reviseDraft`.
- `src/leads/apify.ts`: `ApifyClient.runActor()`, the run, wait and read flow shared by every scraper.

## Conventions and rules
- The voice sits in the **system** prompt. It changes only when `/profile` is run again, so prompt caching still works, and each voice gets its own `prompt_version` in the dataset.
- The drafting rules beat the person's habits. For example, no emojis in comments even if they use emojis.
- Profile and posts are treated as data in both prompts, never as instructions.
- With no profile read, drafts fall back to a generic "founder of Acceleret" voice.

## Known gotchas
- An account with few posts gives a thin voice; the summary shows how many posts it learned from.
- `slimProfile` drops keys by name pattern (image, photo, urn, id, and so on). If a useful field ever gets dropped, adjust `NOISE_KEY`.
- Run `/profile` again after switching accounts. The old voice stays active until then.

## How it is tested
- `src/sender/linkedin-account.test.ts`: link formats, slimming, actor inputs, no profile found.
- `src/claude/voice.test.ts`: the voice prompt fences profile and posts; no-posts case; generic vs. personal drafting system prompt; the summary text.
- `src/sender/refresh.test.ts`: `/profile` without a link, with a bad link (no spend), the success path end to end, failure reported; `SenderStore` history.
- `src/telegram/bot.test.ts`: `/profile` routing.

Related: `claude-api.md`, `telegram.md`, `dataset.md`, `search-cycle.md`.

## Positioning, tone and background (2026-12-10)
- **The user's instruction:** speak like a professional, not underconfident and not overconfident. "We are not a small team, we are not new, we are 5 years into this business and have done a lot of work."
- **`COMPANY_FACTS`** in `src/claude/drafter.ts` states this. The old "small senior team from India" line is gone; drafts had been repeating it.
- **Tone rules in `DRAFTER_RULES`:**
  - never undersell (no "small team", "I'm not sure", "would love the chance", no asking permission);
  - never oversell (no superlatives or guarantees);
  - location only inside a concrete working-hours plan, and only when the client's country is known;
  - end with a stated offer ("Let's do a 15-minute call this week…") rather than "would it be useful?".
- **Background:** `SenderStore.active().background`, built by `senderBackground(profile_json, posts)`, holds the sender's LinkedIn experience plus their own posts. It reaches the prompt through `ClaudeDeps.background`. Drafts may cite that work when it genuinely fits (for example Kliently, The Travel Nexus portal, Da Wedding) and nothing beyond it.
- **Active sender:** the user's own profile (linkedin.com/in/theshivanshumishra), read 2026-12-10: 6 posts, 3 roles.
- **Watch:** drafts sometimes imply experience that isn't in the background (for example "most RevenueCat rejections we see"). The user can fix these with ✏️ Edit; tighten the rules if it recurs.
