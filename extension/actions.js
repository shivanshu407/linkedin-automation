// Injected into a LinkedIn tab by the extension. Performs one approved action and reports exactly what
// happened. LinkedIn's class names are scrambled and change often, so everything is found by accessible
// labels and visible text. Every action is verified; anything not seen to succeed is reported as a failure.
// Error prefixes the bot acts on: CHECKPOINT and LIMIT pause all sending; UNCONFIRMED means "check first".
(() => {
  const opts = { step: 400, scale: 1 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const textOf = (el) => norm(el.innerText ?? el.textContent);
  const ariaOf = (el) => norm(el.getAttribute("aria-label"));
  const enabled = (b) => !b.disabled && b.getAttribute("aria-disabled") !== "true";

  async function waitFor(fn, ms) {
    const end = Date.now() + ms * opts.scale;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(opts.step);
    }
  }

  function pageBlocked() {
    if (/^\/(login|checkpoint|authwall|uas\/login)/.test(location.pathname)) {
      return "CHECKPOINT: LinkedIn wants you to sign in or verify. Open LinkedIn in this Chrome and sort it out.";
    }
    return null;
  }

  function pressEscape(target = document.activeElement || document.body) {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
  }

  // ---------- comment ----------

  const findEditor = () => document.querySelector('[contenteditable="true"][aria-label*="comment" i]');
  const SUBMIT_TEXT = /^(comment|post|reply|submit)$/i;

  /** The nearest enabled "Comment"/"Post" button to the editor, skipping ones that existed before typing. */
  function findSubmit(editor, before) {
    let node = editor;
    for (let i = 0; i < 10 && node; i++, node = node.parentElement) {
      const hit = [...node.querySelectorAll("button")].find(
        (b) => SUBMIT_TEXT.test(textOf(b)) && enabled(b) && !before.has(b) && !b.closest("form")?.textContent?.includes("Report this ad"),
      );
      if (hit) return hit;
    }
    return null;
  }

  function insertText(editor, text) {
    editor.focus();
    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch {
      inserted = false;
    }
    if (!inserted || !textOf(editor).includes(norm(text).slice(0, 30))) {
      // ProseMirror (LinkedIn's editor) also accepts a paste.
      if (typeof DataTransfer !== "undefined" && typeof ClipboardEvent !== "undefined") {
        const dt = new DataTransfer();
        dt.setData("text/plain", text);
        editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      }
    }
    return textOf(editor) === norm(text);
  }

  function clearEditor(editor) {
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    try {
      document.execCommand("delete");
    } catch {
      /* best effort */
    }
  }

  // Comment text can sit in a <p>/<span> that also holds other elements (a line break, "…more"), so match
  // by the element's whole text, skipping anything inside or around the editor.
  function textVisible(text, editor) {
    const snippet = norm(text).slice(0, 60);
    return [...document.querySelectorAll("p, span")].some(
      (el) =>
        !editor?.contains(el) &&
        !el.closest('[contenteditable="true"]') &&
        !el.querySelector('[contenteditable="true"]') &&
        norm(el.textContent).includes(snippet),
    );
  }

  const stopped = () => ({ ok: false, error: pageBlocked() || "STOPPED: no permission to submit" });

  async function allowed(permit) {
    if (!permit) return true;
    try {
      return (await permit()) === true && !pageBlocked();
    } catch {
      return false;
    }
  }

  async function comment(text, dryRun, permit) {
    let editor = await waitFor(findEditor, 15_000);
    if (!editor) {
      const opener = [...document.querySelectorAll("main button, button")].find((b) => ariaOf(b) === "Comment");
      opener?.click();
      editor = await waitFor(findEditor, 8_000);
    }
    if (!editor) return { ok: false, error: "NO_COMMENT_BOX: couldn't find the comment box (comments may be turned off on this post)" };
    if (textVisible(text, editor)) return { ok: true, detail: "this comment was already on the post" };

    const before = new Set(document.querySelectorAll("button"));
    if (!insertText(editor, text)) {
      clearEditor(editor);
      return { ok: false, error: "TYPE_FAILED: the comment box didn't accept the text" };
    }
    const submit = await waitFor(() => findSubmit(editor, before), 6_000);
    if (!submit) {
      clearEditor(editor);
      return { ok: false, error: "NO_SUBMIT: typed the comment but found no Comment/Post button" };
    }
    const label = textOf(submit);
    if (dryRun) {
      clearEditor(editor);
      return { ok: true, detail: `found the comment box and the "${label}" button` };
    }
    if (!(await allowed(permit))) {
      clearEditor(editor);
      return stopped();
    }
    submit.click();
    const seen = await waitFor(() => textVisible(text, findEditor()), 15_000);
    if (!seen) return { ok: false, error: `UNCONFIRMED: clicked "${label}" but didn't see the comment appear` };
    return { ok: true, detail: "comment is showing on the post" };
  }

  // ---------- connect ----------

  function profileName() {
    const main = document.querySelector("main") || document.body;
    const h = main.querySelector("h1, h2");
    return h ? textOf(h) : "";
  }

  /** The profile's top card: the nearest ancestor of the name heading that also holds its buttons. */
  function topCard() {
    const main = document.querySelector("main") || document.body;
    const h = main.querySelector("h1, h2");
    let node = h;
    for (let i = 0; i < 12 && node; i++, node = node.parentElement) {
      if (node.querySelector('button[aria-label="More"], button[aria-label^="Follow "], button[aria-label^="Invite "], button[aria-label^="Message"]')) {
        return node;
      }
    }
    return main;
  }

  const clickables = (root) => [...root.querySelectorAll('button, a, [role="button"], [role="menuitem"]')];

  function findInvite(name) {
    const label = `Invite ${name} to connect`;
    return clickables(document).find((el) => ariaOf(el) === label) || null;
  }

  function isPending(card) {
    return clickables(card).some((el) => /^Pending\b/i.test(textOf(el)) || /^Pending\b/i.test(ariaOf(el)) || /withdraw invitation/i.test(ariaOf(el)));
  }

  // LinkedIn pages carry hidden dialogs from the start (the video player's "Modal Window" and "Caption
  // Settings Dialog"), so only a dialog that is shown and wasn't there before the click counts.
  const DIALOG = '[role="dialog"], [role="alertdialog"], dialog[open], [aria-modal="true"]';
  const shown = (el) =>
    el.getAttribute("aria-hidden") !== "true" && !el.closest('[aria-hidden="true"]') && !el.hidden && getComputedStyle(el).display !== "none";
  const newDialog = (before) => [...document.querySelectorAll(DIALOG)].find((d) => !before.has(d) && shown(d)) || null;
  const inSidebar = (el) => !!el.closest("aside");

  /** A full press for menu items that react to mouse events rather than a bare click. */
  function press(el) {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      const Ctor = type.startsWith("pointer") && typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true }));
    }
    el.click();
  }

  /** LinkedIn confirms a sent invitation with a short notice ("Your invitation to X was sent."). */
  const sentNotice = (name) =>
    [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live]')].some((el) =>
      new RegExp(`invitation (to ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} )?(was )?sent`, "i").test(textOf(el)),
    );

  /** For profiles that keep Connect under More, Pending/Withdraw shows up in that menu instead. */
  async function pendingUnderMore(card) {
    const more = clickables(card).find((b) => ariaOf(b) === "More");
    if (!more) return false;
    more.click();
    const found = await waitFor(
      () => [...document.querySelectorAll('[role="menu"] [role="menuitem"], [role="menu"] a, [role="menu"] button')].some((el) => /^(pending|withdraw)\b/i.test(textOf(el)) || /pending|withdraw/i.test(ariaOf(el))) || null,
      3_000,
    );
    pressEscape();
    return !!found;
  }

  const isSendWithoutNote = (b) => /send without a note/i.test(ariaOf(b) + " " + textOf(b));
  const isSendInvite = (b) => isSendWithoutNote(b) || /^send( now| invitation)?$/i.test(ariaOf(b)) || /^send( now| invitation)?$/i.test(textOf(b));

  function findSendInvite(dialog) {
    const buttons = clickables(dialog);
    return buttons.find(isSendWithoutNote) || buttons.find(isSendInvite) || null;
  }

  function closeDialog(dialog) {
    const dismiss = clickables(dialog).find((b) => /^(dismiss|close|cancel)$/i.test(ariaOf(b)) || /^cancel$/i.test(textOf(b)));
    if (dismiss) dismiss.click();
    else pressEscape(dialog);
  }

  async function connect(dryRun, permit) {
    const name = profileName();
    if (!name) return { ok: false, error: "NO_PROFILE: couldn't read the profile name" };
    const card = topCard();
    if (isPending(card)) return { ok: true, detail: "invitation was already pending" };
    if (/·\s*1st/.test(textOf(card))) return { ok: true, detail: "already connected" };

    let invite = findInvite(name);
    let openedMenu = null;
    if (!invite) {
      // Creators show Follow first and hide Connect under "More".
      const more = clickables(card).find((b) => ariaOf(b) === "More");
      if (more) {
        more.click();
        openedMenu = more;
        // Only this person's invite, or a "Connect" item inside an open menu: never a sidebar suggestion.
        invite = await waitFor(
          () =>
            findInvite(name) ||
            [...document.querySelectorAll('[role="menu"]')]
              .flatMap((m) => clickables(m))
              .find((el) => textOf(el) === "Connect" && !inSidebar(el)) ||
            null,
          5_000,
        );
      }
    }
    if (!invite) {
      if (openedMenu) pressEscape();
      return { ok: false, error: "NO_CONNECT: no Connect option on this profile (maybe already connected, or they limit invitations)" };
    }
    if (dryRun) {
      if (openedMenu) pressEscape();
      return { ok: true, detail: `found the Connect option for ${name}${openedMenu ? " under More" : ""}` };
    }

    const dialogsBefore = new Set(document.querySelectorAll(DIALOG));
    const buttonsBefore = new Set(clickables(document));
    if (!(await allowed(permit))) return stopped();
    press(invite);
    // The invitation window, or its Send button wherever LinkedIn renders it, or an instant "sent" notice.
    const newSend = () => clickables(document).find((b) => !buttonsBefore.has(b) && !inSidebar(b) && isSendInvite(b)) || null;
    const opened = await waitFor(() => newDialog(dialogsBefore) || newSend() || (sentNotice(name) ? "sent" : null), 8_000);
    const dialog = opened && opened !== "sent" ? newDialog(dialogsBefore) || opened.closest(DIALOG) || opened.parentElement : null;
    if (dialog) {
      const LIMIT_TEXT = /invitation limit|weekly limit|reached the limit/i;
      const EMAIL_TEXT = /email address to connect|enter their email/i;
      // The dialog can appear before its buttons and text have rendered.
      await waitFor(() => findSendInvite(dialog) || LIMIT_TEXT.test(textOf(dialog)) || EMAIL_TEXT.test(textOf(dialog)) || null, 6_000);
      const said = textOf(dialog);
      if (LIMIT_TEXT.test(said)) {
        closeDialog(dialog);
        return { ok: false, error: "LIMIT: LinkedIn says the weekly invitation limit is reached" };
      }
      if (dialog.querySelector('input[type="email"]') || EMAIL_TEXT.test(said)) {
        closeDialog(dialog);
        return { ok: false, error: "NEEDS_EMAIL: LinkedIn wants their email address to connect" };
      }
      const send = findSendInvite(dialog);
      if (!send) {
        const seen = clickables(dialog).map((b) => ariaOf(b) || textOf(b)).filter(Boolean).slice(0, 6).join(" | ");
        closeDialog(dialog);
        return { ok: false, error: `NO_SEND: the invitation dialog had no Send button (buttons seen: ${seen || "none"})` };
      }
      if (!(await allowed(permit))) {
        closeDialog(dialog);
        return stopped();
      }
      send.click();
    } else if (opened !== "sent") {
      // Some profiles send straight away with no window: check before calling it a failure.
      if (isPending(topCard()) || (openedMenu && (await pendingUnderMore(topCard())))) return { ok: true, detail: "invitation is pending" };
      const seen = [...document.querySelectorAll(DIALOG)].filter((d) => !dialogsBefore.has(d)).map((d) => ariaOf(d) || textOf(d).slice(0, 40));
      return {
        ok: false,
        error: `NO_DIALOG: clicked Connect but no invitation window opened${seen.length ? ` (new windows: ${seen.slice(0, 3).join(" | ")})` : ""}. Nothing was sent.`,
      };
    }
    const confirmed = await waitFor(() => isPending(topCard()) || sentNotice(name) || null, 10_000);
    if (confirmed || (openedMenu && (await pendingUnderMore(topCard())))) return { ok: true, detail: "invitation is pending" };
    return { ok: false, error: "UNCONFIRMED: clicked Send but couldn't see Pending or a sent notice" };
  }

  // ---------- DM, once they've accepted ----------

  const slugOf = (href) => {
    const m = /\/in\/([^/?#]+)/.exec(href || "");
    return m ? decodeURIComponent(m[1]).toLowerCase() : null;
  };

  /** On the connections page (newest first): is this person among your connections? */
  async function connected(slug) {
    const root = () => document.querySelector("main") || document.body;
    const links = await waitFor(() => {
      const l = [...root().querySelectorAll('a[href*="/in/"]')];
      return l.length ? l : null;
    }, 15_000);
    if (!links) return { ok: false, error: "NO_CONNECTIONS_LIST: couldn't read your connections page" };
    const want = decodeURIComponent(slug).toLowerCase();
    return { ok: true, connected: links.some((a) => slugOf(a.getAttribute("href")) === want) };
  }

  /** On their profile: confirms 1st degree and returns the Message link. */
  async function dmPrepare() {
    const name = await waitFor(() => profileName() || null, 15_000);
    if (!name) return { ok: false, error: "NO_PROFILE: couldn't read the profile" };
    const card = topCard();
    const compose = clickables(card).find((el) => el.tagName === "A" && /\/messaging\/compose\//.test(el.getAttribute("href") || ""));
    // No \b after "1st": adjacent elements can make the text read "· 1stMessage".
    if (!/·\s*1st/.test(textOf(card)) || !compose) {
      return { ok: false, waiting: true, error: "NOT_CONNECTED: their profile doesn't show you as connected yet" };
    }
    return { ok: true, composeUrl: compose.href };
  }

  const findMessageBox = () =>
    document.querySelector('[contenteditable="true"][role="textbox"][aria-label^="Write a message"], .msg-form__contenteditable[contenteditable="true"]');

  /** On the compose page: types the DM, sends it, and confirms it is in the conversation. */
  async function dmSend(text, dryRun, permit) {
    const box = await waitFor(findMessageBox, 20_000);
    if (!box) return { ok: false, error: "NO_MESSAGE_BOX: the message window didn't open" };
    if (textVisible(text, box)) return { ok: true, detail: "this message was already in the conversation" };
    const form = box.closest("form") || document;
    const findSend = () => [...form.querySelectorAll("button")].find((b) => (textOf(b) === "Send" || ariaOf(b) === "Send") && enabled(b)) || null;
    if (!insertText(box, text)) {
      clearEditor(box);
      return { ok: false, error: "TYPE_FAILED: the message box didn't accept the text" };
    }
    const send = await waitFor(findSend, 6_000);
    if (!send) {
      clearEditor(box);
      return { ok: false, error: "NO_SEND: typed the message but the Send button stayed off" };
    }
    if (dryRun) {
      clearEditor(box);
      return { ok: true, detail: 'found the message box and the "Send" button' };
    }
    if (!(await allowed(permit))) {
      clearEditor(box);
      return stopped();
    }
    send.click();
    const seen = await waitFor(() => textVisible(text, findMessageBox()), 15_000);
    if (!seen) return { ok: false, error: "UNCONFIRMED: clicked \"Send\" but didn't see the message in the conversation" };
    return { ok: true, detail: "message is in the conversation" };
  }

  async function run(job, o = {}) {
    const blocked = pageBlocked();
    if (blocked) return { ok: false, error: blocked };
    try {
      if (job.kind === "comment") return await comment(job.text, !!o.dryRun, o.permit);
      if (job.kind === "connect") return await connect(!!o.dryRun, o.permit);
      if (job.kind === "connected") return await connected(job.slug);
      if (job.kind === "dm_prepare") return await dmPrepare();
      if (job.kind === "dm") return await dmSend(job.text, !!o.dryRun, o.permit);
      return { ok: false, error: `UNSUPPORTED: the extension can't do "${job.kind}" yet` };
    } catch (e) {
      return { ok: false, error: `PAGE_ERROR: ${e?.message ?? e}` };
    }
  }

  globalThis.liActions = { run, configure: (o) => Object.assign(opts, o) };
})();
