/** Runs in the extension's isolated world. Read only rendered results, never login or verification forms. */
export async function readResults(expectedQuery, waitMs = 12000) {
  const deadline = Date.now() + waitMs;
  const text = node => (node?.innerText ?? node?.textContent ?? "").trim();
  do {
    if (!location.pathname.startsWith("/search/results/content/") ||
        document.querySelector("form[action*='checkpoint'],input[type=password],iframe[src*='captcha']")) {
      return {status:"verification"};
    }
    if (new URL(location.href).searchParams.get("keywords") !== expectedQuery) return {status:"incomplete"};
    const root = document.querySelector("main");
    if (/commercial use limit|reached your .*search limit|too many requests/i.test(text(root))) return {status:"limit"};
    if (root && !root.querySelector('[aria-busy="true"]')) {
      const cards = root.querySelectorAll(".feed-shared-update-v2, [data-urn^='urn:li:activity:'], [data-chameleon-result-urn*='activity:'], article");
      const posts = new Map();
      let incomplete = false;
      for (const card of cards) {
        if (card.parentElement.closest(".feed-shared-update-v2, [data-urn^='urn:li:activity:']")) continue;
        const link = card.querySelector("a[href*='/feed/update/'],a[href*='/posts/']")?.href;
        const activity = [card.dataset.urn, card.dataset.chameleonResultUrn,
          card.querySelector("[data-urn^='urn:li:activity:']")?.dataset.urn,link]
          .map(s => s?.match(/(?:urn:li:activity:|activity-)(\d{12,22})/)?.[1]).find(Boolean);
        const body = text(card.querySelector(".update-components-text, .feed-shared-update-v2__description, [data-test-id='main-feed-activity-card__commentary'], .feed-shared-text"));
        const actor = card.querySelector(".update-components-actor__title, .update-components-actor__name, .feed-shared-actor__name, .entity-result__title-text");
        const authorName = text(actor?.querySelector('[aria-hidden="true"]') ?? actor);
        if (!activity || !body || !authorName) {
          if (body || activity) incomplete = true;
          continue;
        }
        const date = card.querySelector("time[datetime]")?.getAttribute("datetime");
        posts.set(activity,{
          url:"https://www.linkedin.com/feed/update/urn:li:activity:"+activity+"/",
          text:body,authorName,
          authorHeadline:text(card.querySelector(".update-components-actor__description, .feed-shared-actor__description")) || undefined,
          authorUrl:card.querySelector("a[href*='/in/'],a[href*='/company/']")?.href,
          postedAt: date && Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : undefined,
        });
      }
      if (posts.size && !incomplete) return {status:"ok",posts:[...posts.values()]};
      if (!cards.length && /no results found|we couldn.t find any results/i.test(text(root))) return {status:"ok",posts:[]};
    }
    if (Date.now() >= deadline) break;
    await new Promise(resolve => setTimeout(resolve,250));
  } while (Date.now() < deadline);
  return {status:"incomplete"};
}
