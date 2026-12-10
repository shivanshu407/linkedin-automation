# Testing

## Test Frameworks in Use
Vitest 5 (unit). TypeScript checks run through `tsc` 7.

## How to Run Tests
| Command | What it runs |
|---|---|
| `npm test` | Full suite (`vitest run`) |
| `npm run test:watch` | Re-runs tests as files change |
| `npm run typecheck` | `tsc --noEmit` |
| `npx vitest run src/claude/spend-cap.test.ts` | A single file |

## Test File Conventions
Tests sit next to the code they test as `*.test.ts`. Shared fakes live in `src/test-helpers.ts`.

The Chrome extension (`extension/`, plain JavaScript) is tested from `src/extension/*.test.js`. These are JavaScript files, so `tsc` skips them, and none sit inside the extension folder Chrome loads. `actions.test.js` runs under jsdom (`// @vitest-environment jsdom`) against pages shaped like LinkedIn's, and stubs `document.execCommand`, which jsdom lacks. Waits are shortened with `liActions.configure({ step, scale })`.

## What Must Be Tested
- Any code that calls Claude must go through `structuredCall`, and its tests must use `fakeClient`. Tests never call the real API, because that costs money.
- Changes to the spend cap need tests for both an allowed and a blocked call.

## Mocks, Fakes, and Fixtures
- `fakeClient(response)` stands in for `Anthropic` and exposes `parse` as a `vi.fn`.
- `memoryCap(cap, now)` gives a `SpendCap` backed by in-memory SQLite, with a fixed clock.
- `memoryDeps(response, cap)` gives full `ClaudeDeps` (fake client, cap and call log) over one in-memory database, plus `db` for checking what was logged.

## Known Flaky Tests
None — keep it that way.
