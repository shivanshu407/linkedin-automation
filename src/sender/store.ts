import type { DatabaseSync } from "node:sqlite";
import type { VoiceProfile } from "../claude/voice.js";
import type { LinkedInAccount } from "./linkedin-account.js";

/** Who the messages are sent as. Every reading is kept (dataset); the newest is the active one. */
export class SenderStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date = () => new Date(),
  ) {}

  save(account: LinkedInAccount, voice: VoiceProfile): void {
    this.db
      .prepare(
        "INSERT INTO sender_profiles (linkedin_url, created_at, profile_json, posts_json, voice_json) VALUES (?, ?, ?, ?, ?)",
      )
      .run(account.url, this.now().toISOString(), account.profileJson, JSON.stringify(account.posts), JSON.stringify(voice));
  }

  active(): { url: string; voice: VoiceProfile; postCount: number; background: string } | undefined {
    const row = this.db
      .prepare("SELECT linkedin_url, voice_json, posts_json, profile_json FROM sender_profiles ORDER BY id DESC LIMIT 1")
      .get() as { linkedin_url: string; voice_json: string; posts_json: string; profile_json: string } | undefined;
    if (!row) return undefined;
    const posts = JSON.parse(row.posts_json) as string[];
    return {
      url: row.linkedin_url,
      voice: JSON.parse(row.voice_json) as VoiceProfile,
      postCount: posts.length,
      background: senderBackground(row.profile_json, posts),
    };
  }
}

interface ExperienceEntry {
  position?: string;
  companyName?: string;
  duration?: string;
  description?: string;
}

/** The sender's experience and own posts, as plain text for the drafting prompt. */
export function senderBackground(profileJson: string, posts: string[]): string {
  let experience: ExperienceEntry[] = [];
  try {
    experience = (JSON.parse(profileJson) as { experience?: ExperienceEntry[] }).experience ?? [];
  } catch {
    experience = [];
  }
  const roles = experience
    .filter((e) => e.position || e.companyName)
    .map((e) => `- ${[e.position, e.companyName].filter(Boolean).join(" at ")}${e.duration ? ` (${e.duration})` : ""}${e.description ? `: ${e.description.replace(/\s+/g, " ").trim()}` : ""}`);
  return [
    "Experience:",
    ...(roles.length ? roles : ["- (not listed)"]),
    "",
    "Their own posts about work they've done:",
    ...posts.map((p, i) => `<post_${i + 1}>\n${p.trim()}\n</post_${i + 1}>`),
  ].join("\n");
}
