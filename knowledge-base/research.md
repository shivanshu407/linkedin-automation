# Research: how people automate LinkedIn lead finding (2026-12-09)

**Goal:** win international work (US/UK/EU/AU/CA/Gulf/Singapore clients) from LinkedIn posts where people say they need software built.

## The common setup (n8n + Claude)
1. **Schedule trigger:** runs every few hours.
2. **Find posts:** Apify "LinkedIn post search" actors, given keywords. They run without logging in, so no LinkedIn account is used. Listed prices are roughly $0.29–$2 per 1,000 posts; check the live page before relying on them.
3. **Score with Claude:** Claude returns JSON (fit 1–10, reason, category, country), and a filter step keeps only the strong matches. This is the pattern shared on the n8n forum.
4. **Draft with Claude:** a comment and/or a DM for each post that passes.
5. **Review and log:** results go to Google Sheets, NocoDB, Slack or Telegram.
6. **Send:** either a person sends each one by hand, or it is sent through **Unipile**, an unofficial, reverse-engineered LinkedIn API. Unipile can comment, DM and send invites, from about €49/month for up to 10 accounts.

There are also ready-made "keyword alert" SaaS tools that do only step 2 (Snitchfeed, Hot Lead Alerts, Reduck and others), and sequence tools that do only step 6 (HeyReach, Expandi, Waalaxy).

## Risk (primary source)
- LinkedIn's US User Agreement bans using "bots or other unauthorized automated methods" to add contacts, send messages, or comment on, like or share posts.
- LinkedIn's help page says automated activity can lead to temporary or permanent account restriction.
- Detection signals named in the sources: posting speed (e.g. 40 comments in 10 minutes), templated text, and engagement pods.
- The sources agree that AI drafts posted by a human are much safer than unattended bots. Unipile sending counts as automation.
- Finding posts through Apify doesn't touch our account, so the account risk sits only in the **sending** step.

## Targeting international clients
- Some actors accept a country code, but it's unclear whether that filters on the post or on the author. Don't rely on it.
- More reliable: check the author's profile location and have Claude read clues in the post, such as currency ($, £, €, AUD), time zones, "remote", or a US/UK company.
- Comment threads on public "hiring" posts fill up with "DM me" from other agencies. A specific DM, or a comment that actually answers the post, stands out.
- One channel that keeps coming up: agencies in the US, UK and Australia that sell development work they don't build themselves (white-label partners). One good partner can send several projects a year.
- Write in the buyer's spelling and currency, and address time-zone overlap directly.
- Most of these sources are vendor blogs with no verified conversion data. Treat them as direction, not proof.

## Sources
- https://community.n8n.io/t/i-built-an-n8n-claude-lead-gen-workflow-scrape-ai-score-auto-email-sharing-it/298924
- https://n8n.io/workflows/7844-linkedin-lead-generation-auto-dm-system-with-comment-triggers-using-unipile-and-nocodb/
- https://apify.com/monkey.d.scraping/linkedin-post-search-scraper
- https://apify.com/api-ninja/linkedin-post-search-scraper
- https://www.unipile.com/how-linkedin-api-pricing-works/
- https://www.linkedin.com/legal/user-agreement
- https://www.linkedin.com/help/linkedin/answer/a1340567
- https://linkhub.gg/en/blog/automatisation-linkedin-risques-2026
- https://reduck.ai/use-cases/linkedin-keyword-monitoring-tools
- https://cybridge.in/blog/how-indian-software-companies-get-foreign-clients/
