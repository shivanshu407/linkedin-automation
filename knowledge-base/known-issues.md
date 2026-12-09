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
