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
function profilePage({ hidden = true, dialog = "normal", pending = false, videoDialogs = false, lateButtons = false, degree = "3rd" } = {}) {
  history.replaceState(null, "", "/in/blakewisz/");
  const direct = hidden ? "" : '<button aria-label="Invite Blake Wisz to connect">Connect</button>';
  const pend = pending ? '<button aria-label="Pending, click to withdraw invitation sent to Blake Wisz">Pending</button>' : "";
  document.body.innerHTML = `
    <main>
      <section id="card"><div><h2>Blake Wisz</h2><span>· ${degree}</span></div>
        <div id="btns"><button aria-label="Follow Blake Wisz">Follow</button>${direct}${pend}<button aria-label="More">…</button></div>
      </section>
      <aside><button aria-label="Invite Jake Weller to connect">Connect</button></aside>
    </main>
    ${videoDialogs ? '<div role="dialog" aria-label="Modal Window" aria-hidden="true" style="display:none">This is a modal window.</div><div role="dialog" aria-label="Caption Settings Dialog" aria-hidden="true" style="display:none"><button>Done</button></div>' : ""}`;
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
      const html = d.innerHTML;
      const wire = () => {
        d.querySelector('[aria-label="Send without a note"]')?.addEventListener("click", () => {
          clicks.push("send");
          d.remove();
          document.querySelector("#btns").insertAdjacentHTML("afterbegin", '<button aria-label="Pending, click to withdraw invitation sent to Blake Wisz">Pending</button>');
        });
        d.querySelector('[aria-label="Dismiss"]')?.addEventListener("click", () => d.remove());
      };
      if (lateButtons) {
        d.innerHTML = "";
        setTimeout(() => ((d.innerHTML = html), wire()), 30);
      } else wire();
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

  it("clears the comment and never submits when the office controller is unreachable", async () => {
    const { clicks, ed } = postPage();
    const permit = async () => { throw new Error("offline"); };
    expect((await run({ kind: "comment", text: TEXT }, { permit })).error).toMatch(/^STOPPED/);
    expect(clicks).toEqual([]);
    expect(ed.textContent).toBe("");
  });

  it("rechecks permission at both connection submission points", async () => {
    const { clicks } = profilePage({ hidden: false });
    const replies = [true, false];
    const result = await run({ kind: "connect" }, { permit: async () => replies.shift() });
    expect(result.error).toMatch(/^STOPPED/);
    expect(clicks).toEqual(["invite"]);
  });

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

describe("connect, cases seen live", () => {
  beforeEach(() => (document.body.innerHTML = ""));

  it("ignores LinkedIn's hidden video-player dialogs and uses the real invitation dialog (Sana Altaf, 2026-12-10)", async () => {
    const { clicks } = profilePage({ videoDialogs: true });
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "invitation is pending" });
    expect(clicks).toEqual(["more", "invite", "send"]);
  });

  it("waits for the dialog's buttons when they render after the dialog", async () => {
    const { clicks } = profilePage({ lateButtons: true });
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "invitation is pending" });
    expect(clicks).toContain("send");
  });

  it("treats an existing 1st-degree connection as done", async () => {
    const { clicks } = profilePage({ degree: "1st" });
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "already connected" });
    expect(clicks).toEqual([]);
  });
});

describe("DM after acceptance", () => {
  beforeEach(() => (document.body.innerHTML = ""));
  const DM = "Hi Dee, saw your post about the booking app. Let's do a 15-minute call this week.";

  it("finds them on the connections page by profile link", async () => {
    history.replaceState(null, "", "/mynetwork/invite-connect/connections/");
    document.body.innerHTML = '<main><a href="https://www.linkedin.com/in/someone/">S</a><a href="/in/dee/">Dee</a></main>';
    await expect(run({ kind: "connected", slug: "dee" })).resolves.toEqual({ ok: true, connected: true });
    await expect(run({ kind: "connected", slug: "deeper" })).resolves.toEqual({ ok: true, connected: false });
  });

  it("on their profile, returns the Message link only when they are 1st degree", async () => {
    history.replaceState(null, "", "/in/dee/");
    const page = (deg) =>
      (document.body.innerHTML = `<main><section><div><h2>Dee Smith</h2><span>· ${deg}</span></div><div><a href="https://www.linkedin.com/messaging/compose/?recipient=x">Message</a><button aria-label="More">…</button></div></section></main>`);
    page("1st");
    await expect(run({ kind: "dm_prepare" })).resolves.toEqual({ ok: true, composeUrl: "https://www.linkedin.com/messaging/compose/?recipient=x" });
    page("2nd");
    await expect(run({ kind: "dm_prepare" })).resolves.toMatchObject({ ok: false, waiting: true });
  });

  function composePage({ showsMessage = true } = {}) {
    history.replaceState(null, "", "/messaging/compose/");
    document.body.innerHTML = `<main><ul id="thread"></ul><form><div contenteditable="true" role="textbox" tabindex="0" aria-label="Write a message…"></div><button type="submit" disabled>Send</button></form></main>`;
    const box = document.querySelector('[role="textbox"]');
    const send = document.querySelector("form button");
    const clicks = [];
    send.addEventListener("click", () => {
      clicks.push("send");
      if (showsMessage) document.querySelector("#thread").innerHTML = `<li><p>${box.textContent}</p></li>`;
      box.textContent = "";
    });
    document.execCommand = (cmd, _ui, value) => {
      if (cmd === "insertText") {
        box.textContent = value;
        send.disabled = false;
        return true;
      }
      if (cmd === "delete") {
        box.textContent = "";
        send.disabled = true;
        return true;
      }
      return false;
    };
    return { box, clicks };
  }

  it("types the DM, sends it, and confirms it is in the conversation", async () => {
    const { clicks } = composePage();
    await expect(run({ kind: "dm", text: DM })).resolves.toEqual({ ok: true, detail: "message is in the conversation" });
    expect(clicks).toEqual(["send"]);
  });

  it("aborts the final DM submit after Stop", async () => {
    const { clicks, box } = composePage();
    expect((await run({ kind: "dm", text: DM }, { permit: async () => false })).error).toMatch(/^STOPPED/);
    expect(clicks).toEqual([]);
    expect(box.textContent).toBe("");
  });

  it("in a dry run finds the box and Send, sends nothing, and clears the box", async () => {
    const { clicks, box } = composePage();
    await expect(run({ kind: "dm", text: DM }, { dryRun: true })).resolves.toEqual({ ok: true, detail: 'found the message box and the "Send" button' });
    expect(clicks).toEqual([]);
    expect(box.textContent).toBe("");
  });

  it("doesn't send the same DM twice", async () => {
    const { clicks } = composePage();
    document.querySelector("#thread").innerHTML = `<li><p>${DM}</p></li>`;
    await expect(run({ kind: "dm", text: DM })).resolves.toMatchObject({ ok: true, detail: "this message was already in the conversation" });
    expect(clicks).toEqual([]);
  });

  it("reports UNCONFIRMED when the sent message doesn't show up", async () => {
    composePage({ showsMessage: false });
    const res = await run({ kind: "dm", text: DM });
    expect(res.error).toMatch(/^UNCONFIRMED/);
  });
});

/**
 * A profile shaped like Sana Altaf's (read live on 2026-12-10): Follow and Message, Connect only as an
 * <a role="menuitem"> link inside the More menu, sidebar suggestions that render late, and Pending shown
 * only inside the More menu after sending.
 */
function creatorProfile({ window: kind = "aria-modal", notice = false, opens = true } = {}) {
  history.replaceState(null, "", "/in/sana/");
  document.body.innerHTML = `
    <main>
      <section id="card"><div><h2>Sana Altaf</h2><span>· 3rd</span></div>
        <div><button aria-label="Follow Sana Altaf">Follow</button><a href="/messaging/compose/">Message</a><button aria-label="More">…</button></div>
      </section>
      <aside id="side"></aside>
    </main>
    <div role="dialog" aria-label="Modal Window" aria-hidden="true" style="display:none">This is a modal window.</div>`;
  const clicks = [];
  let sent = false;
  document.querySelector('[aria-label="More"]').addEventListener("click", () => {
    clicks.push("more");
    // Sidebar suggestions finish loading just as the menu opens.
    document.querySelector("#side").innerHTML = '<button aria-label="Invite Syed Hussain to connect">Connect</button>';
    document.querySelector('#side button').addEventListener("click", () => clicks.push("SIDEBAR"));
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    menu.innerHTML = sent
      ? '<a role="menuitem" href="/in/sana/" aria-label="Pending, click to withdraw invitation sent to Sana Altaf">Pending</a>'
      : '<a role="menuitem" href="/in/sana/">Save to PDF</a><a role="menuitem" href="/in/sana/" aria-label="Invite Sana Altaf to connect"><div><p>Connect</p></div></a>';
    const invite = menu.querySelector('[aria-label="Invite Sana Altaf to connect"]');
    invite?.addEventListener("click", (e) => {
      e.preventDefault();
      clicks.push("invite");
      if (!opens) return;
      const w = document.createElement("div");
      if (kind === "aria-modal") w.setAttribute("aria-modal", "true");
      else w.setAttribute("role", "dialog");
      w.innerHTML = '<button aria-label="Dismiss">x</button><button>Add a note</button><button aria-label="Send without a note">Send without a note</button>';
      w.querySelector('[aria-label="Send without a note"]').addEventListener("click", () => {
        clicks.push("send");
        sent = true;
        w.remove();
        if (notice) document.body.insertAdjacentHTML("beforeend", '<div role="alert">Your invitation to Sana Altaf was sent.</div>');
      });
      document.body.append(w);
    });
    document.body.append(menu);
    document.addEventListener("keydown", (e) => e.key === "Escape" && menu.remove(), { once: true });
  });
  return { clicks };
}

describe("connect on a profile like Sana Altaf's", () => {
  beforeEach(() => (document.body.innerHTML = ""));

  it("uses this person's Connect link under More, never the late-loading sidebar suggestion, and confirms Pending inside More", async () => {
    const { clicks } = creatorProfile();
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "invitation is pending" });
    expect(clicks).not.toContain("SIDEBAR");
    expect(clicks.slice(0, 3)).toEqual(["more", "invite", "send"]);
  });

  it("accepts LinkedIn's 'invitation was sent' notice as confirmation", async () => {
    const { clicks } = creatorProfile({ window: "role", notice: true });
    await expect(run({ kind: "connect", text: "" })).resolves.toEqual({ ok: true, detail: "invitation is pending" });
    expect(clicks).toContain("send");
  });

  it("says plainly that nothing was sent when no invitation window opens", async () => {
    const { clicks } = creatorProfile({ opens: false });
    const res = await run({ kind: "connect", text: "" });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/^NO_DIALOG: .*Nothing was sent\.$/);
    expect(clicks).not.toContain("SIDEBAR");
  });
});
