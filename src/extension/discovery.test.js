// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readResults } from "../../discovery-extension/read.js";

const query = "need a CRM";
const results = "/search/results/content/?keywords=need+a+CRM";
const card = `<article class="feed-shared-update-v2" data-urn="urn:li:activity:123456789123456789">
<a href="https://www.linkedin.com/in/sam"><span class="update-components-actor__title">Sam</span></a>
<time datetime="2026-12-11T10:00:00Z"></time>
<div class="update-components-text">Need help migrating our CRM</div></article>`;
beforeEach(() => {
  history.replaceState(null,"",results);
  document.body.innerHTML = "<main></main>";
});

describe("discovery reader", () => {
  it("collects one visible post per activity and preserves the profile and post date", async () => {
    document.querySelector("main").innerHTML=card+card;
    expect(await readResults(query,0)).toMatchObject({status:"ok", posts:[{
      url:"https://www.linkedin.com/feed/update/urn:li:activity:123456789123456789/",
      authorName:"Sam",authorUrl:"https://www.linkedin.com/in/sam",
      postedAt:"2026-12-11T10:00:00.000Z",text:"Need help migrating our CRM",
    }]});
  });
  it("never treats verification, limits or missing results as a valid empty response", async () => {
    expect(await readResults(query,0)).toEqual({status:"incomplete"});
    document.querySelector("main").textContent="No results found";
    expect(await readResults(query,0)).toEqual({status:"ok",posts:[]});
    expect(await readResults("another query",0)).toEqual({status:"incomplete"});
    document.querySelector("main").innerHTML=card.replace("update-components-text","unknown");
    expect(await readResults(query,0)).toEqual({status:"incomplete"});
    document.querySelector("main").textContent="You reached your weekly search limit";
    expect(await readResults(query,0)).toEqual({status:"limit"});
    history.replaceState(null,"","/checkpoint/");
    expect(await readResults(query,0)).toEqual({status:"verification"});
  });
  it("claims, reads and acknowledges a single job using mocked browser and local controller",async()=>{
    vi.useFakeTimers();
    try {
      const receive = vi.fn();
      const job = {id:"one",query,since:new Date().toISOString(),wide:true};
      const fetch = vi.fn().mockResolvedValueOnce(Response.json({running:true,job}))
        .mockResolvedValueOnce(Response.json({running:true})).mockResolvedValueOnce(Response.json({}))
        .mockResolvedValueOnce(Response.json({running:false}));
      let tab;
      const chrome = {
        alarms:{create:vi.fn(),onAlarm:{addListener:vi.fn()}},
        runtime:{onInstalled:{addListener:vi.fn()},onStartup:{addListener:vi.fn()},onMessage:{addListener:receive}},
        storage:{local:{get:async()=>({key:"fake"})},session:{get:async()=>({}),set:vi.fn()}},
        tabs:{create:async ({url})=>tab={id:77,status:"complete",url},get:async()=>tab},
        scripting:{executeScript:vi.fn(async()=>[{result:{status:"ok",posts:[]}}])},
      };
      vi.stubGlobal("chrome",chrome); vi.stubGlobal("fetch",fetch);
      await import("../../discovery-extension/background.js");
      await receive.mock.calls[0][0]("connected");
      await vi.advanceTimersByTimeAsync(1000);
      expect(chrome.scripting.executeScript).toHaveBeenCalledOnce();
      expect(new URL(tab.url).searchParams.get("keywords")).toBe(query);
      expect(fetch.mock.calls[2][0]).toBe("http://127.0.0.1:47616/discovery/one");
      expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({status:"ok",posts:[]});
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });
});
