# Known Issues

## ISSUE-001: A topic file named claude.md loads as CLAUDE.md on Windows
**Status**: Resolved
**Severity**: Low
**Discovered**: 2026-12-09
**Resolved**: 2026-12-09
**Symptom**: `knowledge-base/claude.md` was injected into the session as project instructions.
**Root Cause**: Windows filenames ignore case, so Claude Code picks up `claude.md` as a `CLAUDE.md` instructions file.
**Workaround**: Don't name any file `claude.md`.
**Fix**: Renamed it to `claude-api.md`.
**Regression Test**: none (naming convention, recorded here)

## ISSUE-002: Posted comment reported as UNCONFIRMED
**Status**: Resolved
**Severity**: Medium
**Discovered**: 2026-12-10
**Resolved**: 2026-12-10
**Symptom**: The Project Wire comment was posted, but the extension reported `UNCONFIRMED: clicked "Comment" but didn't see the comment appear`. Telegram told the user to check before posting by hand.
**Root Cause**: `commentVisible()` in `extension/actions.js` only matched elements with no child elements. LinkedIn rendered that comment as `p > span` with a nested element inside the text, so no such element contained it.
**Workaround**: For an UNCONFIRMED result, check the post before posting by hand.
**Fix**: Match `p`/`span` elements by their whole `textContent` (excluding the editor and anything containing it). The job was corrected to `sent` after checking the live post.
**Regression Test**: `src/extension/actions.test.js` › "confirms a comment LinkedIn renders with nested elements inside the text" (fails on the old code)
