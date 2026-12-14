# Office PC search catalogue

The local LinkedIn search catalogue covers people commissioning software and teams describing a problem before they ask for outside help. The catalogue supplies query text and labels. Scheduling, scoring and Telegram delivery are separate.

## Where to change it

`src/leads/office-queries.ts` exports `OFFICE_QUERIES`. The first 100 entries reuse `DEFAULT_QUERIES` in their original order. The Apify configuration in `src/leads/searches.ts` keeps its 100-query default. The office additions pair one intent phrase with five individually chosen scopes per group.

| Category | Count | Example |
| --- | ---: | --- |
| original | 100 | Existing agency, specialist and software requests |
| purchase | 100 | Request for proposals for a member portal |
| problem | 100 | A team has outgrown Excel for tracking orders |
| referral | 75 | A request for a CRM implementation partner |
| rescue | 65 | A developer stopped responding before launch |
| outsourcing | 60 | An agency wants to outsource website maintenance |

Keep the sequence stable when editing a catalogue already in use. One post can appear in more than one search. Evaluate the mix using unique leads, approvals and paid review costs. A query count alone cannot establish throughput or lead quality.

## Free checks

`src/leads/prefilter.ts` runs before a paid model call. First-person descriptions of a concrete bottleneck must mention an operational task or business tool. A stalled handoff from the author's developer can also qualify. Obvious sales pitches do not qualify through this path. A fixed-price or paid-project phrase needs a digital scope to qualify on that signal alone.

Employment ads, job seekers and recruiter profiles stay excluded. A hiring tag by itself does not block a software project with explicit payment terms. The separate `hasProjectBudget` check is unchanged. A passed filter is only permission to evaluate the post. It does not create a lead or authorize outreach.

## Limitations and testing

LinkedIn can return loose matches. Generic words and first-person examples can also pass the local rules. The model decides whether a post is useful. Existing post IDs already marked seen are not automatically evaluated again.

Run `npm test -- src/leads/office-queries.test.ts src/leads/prefilter.test.ts src/leads/searches.test.ts src/pipeline.test.ts`. Tests check normalized uniqueness, category counts, the old default, a first-person example from each extra search, exclusions and model routing. They use synthetic posts and cannot measure live yield.

See [Search cycle](search-cycle.md), [AI scoring](claude-api.md) and [Testing](testing.md).
