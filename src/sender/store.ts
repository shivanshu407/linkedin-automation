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

  active(): { url: string; voice: VoiceProfile; postCount: number } | undefined {
    const row = this.db
      .prepare("SELECT linkedin_url, voice_json, posts_json FROM sender_profiles ORDER BY id DESC LIMIT 1")
      .get() as { linkedin_url: string; voice_json: string; posts_json: string } | undefined;
    if (!row) return undefined;
    return {
      url: row.linkedin_url,
      voice: JSON.parse(row.voice_json) as VoiceProfile,
      postCount: (JSON.parse(row.posts_json) as unknown[]).length,
    };
  }
}
