import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { AppState, openDb } from "./db.js";

describe("openDb", () => {
  it("adds columns introduced later to a database created by an older version", () => {
    const path = join(mkdtempSync(join(tmpdir(), "db-")), "app.db");
    const old = new DatabaseSync(path);
    old.exec("CREATE TABLE posts (id TEXT PRIMARY KEY, url TEXT NOT NULL, text TEXT NOT NULL, author_name TEXT NOT NULL, author_headline TEXT, author_location TEXT, posted_at TEXT, first_seen TEXT NOT NULL)");
    old.exec("INSERT INTO posts VALUES ('p', 'u', 't', 'a', NULL, NULL, NULL, '2026-12-09')");
    old.close();

    const db = openDb(path);
    const cols = (db.prepare("PRAGMA table_info(posts)").all() as unknown as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("search_region");
    expect(db.prepare("SELECT id FROM posts").all()).toHaveLength(1);
  });
});

describe("AppState", () => {
  it("stores and overwrites values by key", () => {
    const s = new AppState(openDb(":memory:"));
    expect(s.get("k")).toBeUndefined();
    s.set("k", "1");
    s.set("k", "2");
    expect(s.get("k")).toBe("2");
  });
});
