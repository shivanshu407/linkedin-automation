# Acceleret LinkedIn bot: operator guide

This guide is for the person who looks after the LinkedIn outreach bot day to day. You don't need to code.

## What the bot does
- **Every 30 minutes** it checks for new software projects. Every six hours it also checks the past day for requests that appeared late. It filters out job ads, people looking for work and vendors. Claude then scores what's left.
- **Quiet searches are normal.** Scheduled searches send lead cards and warnings only. A continuing problem alerts once. Use `/status` to see the latest search and 24-hour counts.
- **Good leads arrive in Telegram** (bot: **@Linkedinkabot**) as a card with:
  - the post;
  - a drafted **comment** for the post;
  - a drafted **DM** for the author.
- When you tap **✅ Approve**, Chrome on your computer posts the comment on LinkedIn from Shivanshu's account. About 5 minutes later it sends the author a connection request. The DM goes out **automatically once they accept**.
- Everything runs on a Google Cloud server, so it keeps working when Shivanshu's laptop is off. The only part on your computer is Chrome, which does the actual posting.

## Your daily job
1. **Review lead cards in Telegram** as they come in. For each card:
   - **✅ Approve**: the comment, connection request and DM are sent for you. Approve only if you'd be happy for Shivanshu's name to be on that reply.
   - **🚫 Don't respond**: closes the lead. Nothing is sent.
   - **✏️ Edit**: type what to change in plain words (for example "shorter, mention we've built CRMs", or "drop the call line"). Claude rewrites it and sends you a new card to approve.
2. **Keep your computer on with Chrome open** during working hours. Posting only happens while Chrome is open. Approved items wait in the queue until it is.
3. **Read the bot's messages**:
   - "✅ Done: …" means it worked.
   - "⚠️ Couldn't …" means it didn't. It tells you why and, where needed, gives the text to post by hand with an **Open post** / **Open profile** button.
   - "⏸ All sending is paused" means LinkedIn asked for a verification or the weekly invitation limit was hit. Open LinkedIn in Chrome, sort it out, then send `/resume`.
   - "⌛ … hasn't accepted in 14 days" means that DM won't be sent. Nothing to do.
4. When someone **replies** on LinkedIn, answer them yourself from LinkedIn, or hand over to Shivanshu.

## Telegram commands
| Command | What it does |
|---|---|
| `/status` | Show the latest search report and 24-hour totals without running a search |
| `/prospects` | Review up to five additional project requests from the past 72 hours. Tap a title to open the post. Check the location, budget and whether the poster is the buyer. This command doesn't contact anyone. |
| `/search` | Search LinkedIn now and send the results summary even if there are no leads |
| `/queue` | Shows what's waiting to be sent, DMs waiting for acceptance, and today's counts |
| `/pause` | Stops all sending immediately (searching continues) |
| `/resume` | Starts sending again |
| `/profile` | Shows whose voice the drafts are written in |
| `/cancel` | Cancels an edit you started |
| `/help` | Short help |

Safety limits are built in: at most 15 comments, 10 connection requests and 15 DMs in any 24 hours.

## One-time setup on your computer (about 5 minutes)
1. **Telegram:** Shivanshu adds you to the bot's group chat, so lead cards come to you too.
2. **Chrome:** use the Chrome profile where **Shivanshu's LinkedIn account is logged in**. Shivanshu logs in once; if LinkedIn asks for a code, he gives it to you.
3. **Install the sender extension:**
   1. Get the file `Acceleret-LinkedIn-Sender.zip` from Shivanshu. It contains a private key, so don't share it.
   2. Unzip it to a permanent folder, for example `Documents\Acceleret-LinkedIn-Sender`. Don't delete this folder later; Chrome runs the extension from it.
   3. Open `chrome://extensions`, switch on **Developer mode** (top right), click **Load unpacked**, and choose that folder.
   4. Pin the extension (puzzle icon → pin) and click it. It should say **"Waiting (nothing due)"**.
   5. The first time, **Dry run** is ticked. Approve one lead: Telegram should say "🧪 Dry run OK…" and nothing is posted. Then untick **Dry run** and send `/resume` in Telegram.

## If something looks wrong
| You see | Do this |
|---|---|
| Extension says "Bot not running" or "Token rejected" | Message Shivanshu: the server needs a look. |
| No leads lately | Send `/status`. If the last search is over an hour old and none is running, or the bot doesn't reply, message Shivanshu. |
| Lots of "⚠️ Couldn't…" in a row | Send `/pause`, check LinkedIn in Chrome, and tell Shivanshu. LinkedIn may have changed its page layout. |
| LinkedIn shows a security check or "unusual activity" | Send `/pause` straight away and tell Shivanshu. Don't keep sending. |

## Good judgement
- The bot drafts, but **you decide**. Reject anything that sounds generic, salesy or not like Shivanshu.
- Never approve a reply to a post asking for something we don't do, or from someone clearly in a job hunt.
- Quality over volume: a few strong replies a day beat many weak ones.
