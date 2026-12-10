// @vitest-environment jsdom
// Tests the extension's page script against pages shaped like LinkedIn's (structure read on 2026-12-10).
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

beforeAll(async () => {
  await import("../../extension/actions.js");
  globalThis.liActions.configure({ step: 5, scale: 0.01 });
});

const run = (job, opts) => globalThis.liActions.run(job, opts);
const TEXT = "Done RevenueCat setups and App Store review notes before. Happy to help.";

/** A post page: the action-bar "Comment" button, the comment editor, and a "Report this ad" form. */
function postPage({ editor = true, showsComment = true, renderComment = (t) => `<p>${t}</p>` } = {}) {
  history.replaceState(null, "", "/posts/blakewisz_activity-1");
  document.body.innerHTML = `
    <main>
      <button aria-label="Comment">71</button>
      <div id="box"><div>${editor ? '<div contenteditable="true" role="textbox" tabindex="0" aria-label="Text editor for creating comment"></div>' : ""}</div><div id="actions"></div></div>
      <div id="comments"></div>
      <form><button aria-label="Report this ad">!</button><button type="submit" disabled>Submit</button></form>
    </main>`;
  const ed = document.querySelector('[contenteditable="true"]');
  const clicks = [];
  document.querySelector('[aria-label="Comment"]').addEventListener("click", () => clicks.push("action-bar"));
  // LinkedIn shows the post button only once there is text.
  document.execCommand = (cmd, _ui, value) => {
    if (cmd === "insertText") {
      ed.textContent = value;
      if (!document.querySelector("#actions button")) {
        const b = document.createElement("button");
        b.textContent = "Comment";
        b.addEventListener("click", () => {
          clicks.push("submit");
          if (showsComment) document.querySelector("#comments").innerHTML = renderComment(ed.textContent);
          ed.textContent = "";
        });
        document.querySelector("#actions").append(b);
      }
      return true;
    }
    if (cmd === "delete") {
      ed.textContent = "";
      return true;
    }
    return false;
  };
  return { ed, clicks };
}

/** A creator's profile: Follow first, Connect hidden under More, and a sidebar inviting someone else. */
function profilePage({ hidden = true, dialog = "normal", pending = false } = {}) {
  history.replaceState(null, "", "/in/blakewisz/");
  const direct = hidden ? "" : '<button aria-label="Invite Blake Wisz to connect">Connect</button>';
  const pend = pending ? '<button aria-label="Pending, click to withdraw invitation sent to Blake Wisz">Pending</button>' : "";
  document.body.innerHTML = `
    <main>
      <section id="card"><div><h2>Blake Wisz</h2></div>
        <div id="btns"><button aria-label="Follow Blake Wisz">Follow</button>${direct}${pend}<button aria-label="More">…</button></div>
      </section>
      <aside><button aria-label="Invite Jake Weller to connect">Connect</button></aside>
    </main>`;
  const clicks = [];
  document.querySelector('[aria-label="Invite Jake Weller to connect"]').addEventListener("click", () => clicks.push("SIDEBAR"));
  const wireInvite = (el) =>
    el.addEventListener("click", () => {
      clicks.push("invite");
      const d = document.createElement("div");
      d.setAttribute("role", "dialog");
      d.innerHTML =
        dialog === "limit"
          ? '<p>You’ve reached the weekly invitation limit</p><button aria-label="Dismiss">x</button>'
          : '<button aria-label="Dismiss">x</button><button aria-label="Send without a note">Send without a note</button>';
      d.querySelector('[aria-label="Send without a note"]')?.addEventListener("click", () => {
        clicks.push("send");
        d.remove();
        document.querySelector("#btns").insertAdjacentHTML("afterbegin", '<button aria-label="Pending, click to withdraw invitation sent to Blake Wisz">Pending</button>');
      });
      d.querySelector('[aria-label="Dismiss"]').addEventListener("click", () => d.remove());
      document.body.append(d);
    });
  if (!hidden) wireInvite(document.querySelector('[aria-label="Invite Blake Wisz to connect"]'));
  document.querySelector('[aria-label="More"]').addEventListener("click", () => {
    clicks.push("more");
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menu.innerHTML = '<div role="menuitem" aria-label="Invite Blake Wisz to connect">Connect</div>';
    wireInvite(menu.firstElementChild);
    document.body.append(menu);
  });
  return { clicks };
}

describe("comment", () => {
  beforeEach(() => (document.body.innerHTML = ""));

  it("types the comment, clicks the button that appeared next to the box, and confirms it is showing", async () => {
    const { clicks } = postPage();
    await expect(run({ kind: "comment", text: TEXT })).resolves.toEqual({ ok: true, detail: "comment is showing on the post" });
    expect(clicks).toEqual(["submit"]);
    expect(document.querySelector("#comments").textContent).toBe(TEXT);
  });

  it("confirms a comment LinkedIn renders with nested elements inside the text (seen live on 2026-12-10)", async () => {
    postPage({ renderComment: (t) => `<div><p><span>${t.slice(0, 40)}<br>${t.slice(40)}<button>…more</button></span></p></div>` });
    await expect(run({ kind: "comment", text: TEXT })).resolves.toEqual({ ok: true, detail: "comment is showing on the post" });
  });

  it("in a dry run finds the box and button, clicks nothing, and leaves the box empty", async () => {
    const { clicks, ed } = postPage();
    await expect(run({ kind: "comment", text: TEXT }, { dryRun: true })).resolves.toEqual({
      ok: true,
      detail: 'found the comment box and the "Comment" button',
    });
    expect(clicks).toEqual([]);
    expect(ed.textContent).toBe("");
  });

  it("reports UNCONFIRMED when the comment doesn't appear after clicking", async () => {
    postPage({ showsComment: false });
    const res = await run({ kind: "comment", text: TEXT });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/^UNCONFIRMED/);
  });

  it("fails clearly when the post has no comment box", async () => {
    postPage({ editor: false });
    const res = await run({ kind: "comment", text: TEXT });
    expect(res).toMatchObject({ ok: false });
    expect(res.error).toMatch(/^NO_COMMENT_BOX/);
  });

  it("doesn't comment twice when the same comment is already there", async () => {
    const { clicks } = postPage();
    document.querySelector("#comments").innerHTML = `<p>${TEXT}</p>`;
    await expect(run({ kind: "comment", text: TEXT })).resolves.toMatchObject({ ok: true, detail: "this comment was already on the post" });
    expect(clicks).toEqual([]);
  });

  it("stops with CHECKPOINT on a sign-in or verification page", async () => {
    postPage();
    history.replaceState(null, "", "/checkpoint/challenge/abc");
    const res = await run({ kind: "comment", text: TEXT });
    expect(res.error).toMatch(/^CHECKPOINT/);
  });
});

describe("connect", () => {
  beforeEach(() => (document.body.innerHTML = ""));

  it("finds Connect under More for that exact person, sends without a note, and confirms Pending", async () => {
    const { clicks } = profilePage();
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "invitation is pending" });
    expect(clicks).toEqual(["more", "invite", "send"]);
  });

  it("never clicks another person's Connect button in the sidebar", async () => {
    const { clicks } = profilePage({ hidden: false });
    await run({ kind: "connect", text: "" });
    expect(clicks).not.toContain("SIDEBAR");
    expect(clicks).toEqual(["invite", "send"]);
  });

  it("in a dry run only looks, and never clicks Connect", async () => {
    const { clicks } = profilePage();
    await expect(run({ kind: "connect", text: "" }, { dryRun: true })).resolves.toEqual({
      ok: true,
      detail: "found the Connect option for Blake Wisz under More",
    });
    expect(clicks).toEqual(["more"]);
  });

  it("reports LIMIT when LinkedIn says the weekly invitation limit is reached", async () => {
    profilePage({ dialog: "limit" });
    const res = await run({ kind: "connect", text: "" });
    expect(res.error).toMatch(/^LIMIT/);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("treats an already-pending invitation as done", async () => {
    const { clicks } = profilePage({ pending: true });
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "invitation was already pending" });
    expect(clicks).toEqual([]);
  });
});
