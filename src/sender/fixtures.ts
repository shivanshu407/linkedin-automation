import type { VoiceProfile } from "../claude/voice.js";

/** Shared sample voice for tests. */
export const sampleVoice: VoiceProfile = {
  name: "Shivanshu",
  role: "Co-founder",
  company: "Acceleret",
  location: "India",
  summary: "Builds CRMs and automation for travel and retail businesses.",
  expertise: ["CRMs", "WhatsApp automation"],
  tone: ["direct", "friendly"],
  writing_habits: ["short sentences", "signs off with 'Cheers'"],
  phrases: ["ship it"],
  avoid: ["corporate jargon"],
  example_lines: ["We shipped the CRM in six weeks."],
};
