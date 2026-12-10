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
  function commentVisible(text, editor) {
    const snippet = norm(text).slice(0, 60);
    return [...document.querySelectorAll("p, span")].some(
      (el) =>
        !editor?.contains(el) &&
        !el.closest('[contenteditable="true"]') &&
        !el.querySelector('[contenteditable="true"]') &&
        norm(el.textContent).includes(snippet),
    );
  }

  async function comment(text, dryRun) {
    let editor = await waitFor(findEditor, 15_000);
    if (!editor) {
      const opener = [...document.querySelectorAll("main button, button")].find((b) => ariaOf(b) === "Comment");
      opener?.click();
      editor = await waitFor(findEditor, 8_000);
    }
    if (!editor) return { ok: false, error: "NO_COMMENT_BOX: couldn't find the comment box (comments may be turned off on this post)" };
    if (commentVisible(text, editor)) return { ok: true, detail: "this comment was already on the post" };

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
    submit.click();
    const seen = await waitFor(() => commentVisible(text, findEditor()), 15_000);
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

  const findDialog = () => document.querySelector('[role="dialog"], [role="alertdialog"]');

  function closeDialog(dialog) {
    const dismiss = clickables(dialog).find((b) => /^(dismiss|close|cancel)$/i.test(ariaOf(b)) || /^cancel$/i.test(textOf(b)));
    if (dismiss) dismiss.click();
    else pressEscape(dialog);
  }

  async function connect(dryRun) {
    const name = profileName();
    if (!name) return { ok: false, error: "NO_PROFILE: couldn't read the profile name" };
    const card = topCard();
    if (isPending(card)) return { ok: true, detail: "invitation was already pending" };

    let invite = findInvite(name);
    let openedMenu = null;
    if (!invite) {
      // Creators show Follow first and hide Connect under "More".
      const more = clickables(card).find((b) => ariaOf(b) === "More");
      if (more) {
        const before = new Set(clickables(document));
        more.click();
        openedMenu = more;
        invite = await waitFor(
          () => findInvite(name) || clickables(document).find((el) => !before.has(el) && textOf(el) === "Connect") || null,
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

    invite.click();
    const dialog = await waitFor(findDialog, 8_000);
    if (dialog) {
      const said = textOf(dialog);
      if (/invitation limit|weekly limit|reached the limit/i.test(said)) {
        closeDialog(dialog);
        return { ok: false, error: "LIMIT: LinkedIn says the weekly invitation limit is reached" };
      }
      if (dialog.querySelector('input[type="email"]') || /email address to connect|enter their email/i.test(said)) {
        closeDialog(dialog);
        return { ok: false, error: "NEEDS_EMAIL: LinkedIn wants their email address to connect" };
      }
      const send =
        clickables(dialog).find((b) => /send without a note/i.test(ariaOf(b) + " " + textOf(b))) ||
        clickables(dialog).find((b) => /^send( now| invitation)?$/i.test(ariaOf(b)) || /^send$/i.test(textOf(b)));
      if (!send) {
        closeDialog(dialog);
        return { ok: false, error: "NO_SEND: the invitation dialog had no Send button" };
      }
      send.click();
    }
    const pending = await waitFor(() => isPending(topCard()), 10_000);
    if (!pending) return { ok: false, error: "UNCONFIRMED: clicked Connect but the profile doesn't show Pending" };
    return { ok: true, detail: "invitation is pending" };
  }

  async function run(job, o = {}) {
    const blocked = pageBlocked();
    if (blocked) return { ok: false, error: blocked };
    try {
      if (job.kind === "comment") return await comment(job.text, !!o.dryRun);
      if (job.kind === "connect") return await connect(!!o.dryRun);
      return { ok: false, error: `UNSUPPORTED: the extension can't do "${job.kind}" yet` };
    } catch (e) {
      return { ok: false, error: `PAGE_ERROR: ${e?.message ?? e}` };
    }
  }

  globalThis.liActions = { run, configure: (o) => Object.assign(opts, o) };
})();
