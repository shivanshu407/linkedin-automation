import { describe, expect, it } from "vitest";
import { ensureToken } from "./setup-cli.js";

describe("ensureToken", () => {
  it("adds a token when .env has none, keeping the rest", () => {
    const r = ensureToken("A=1\nB=2", () => "new");
    expect(r).toEqual({ envText: "A=1\nB=2\nSENDER_API_TOKEN=new\n", token: "new", created: true });
  });

  it("fills an empty SENDER_API_TOKEN line instead of adding a second one", () => {
    const r = ensureToken("A=1\nSENDER_API_TOKEN=\n", () => "new");
    expect(r.envText.match(/SENDER_API_TOKEN/g)).toHaveLength(1);
    expect(r.token).toBe("new");
  });

  it("keeps an existing token", () => {
    expect(ensureToken("SENDER_API_TOKEN=abc\n", () => "new")).toMatchObject({ token: "abc", created: false });
  });
});
