import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { openDb } from "../db.js";
import { LeadStore } from "../leads/store.js";
import { samplePost,sampleScore } from "../leads/fixtures.js";
import { OFFICE_QUERIES } from "../leads/office-queries.js";
import { memoryDeps, type FakeResponse } from "../test-helpers.js";
import { triagePost } from "../claude/gate.js";
import { Office } from "./controller.js";
import { Reviews } from "./review.js";
import { officeServer } from "./server.js";
import { TARGET,WINDOW } from "./discovery.js";

const post = {...samplePost,id:undefined,url:"https://www.linkedin.com/feed/update/urn:li:activity:123456789123456789/"};
const sample = {status:"ok", posts:[post]};
const at = Date.parse("2026-12-10T12:00:00Z");
const buyer = {parsed_output:{decision:"buyer",reason:"clinic project"}};
const scored = {parsed_output:sampleScore};
const draft = {parsed_output:{comment:"What is the biggest scheduling bottleneck?",dm:"We can review the workflow."}};

function setup(responses:FakeResponse[] = [buyer,scored,draft], mode:"live"|"pilot"="live") {
  const {db,deps,parse} = memoryDeps(responses);
  let time = at;
  const now = () => new Date(time);
  const store = new LeadStore(db,now);
  const office = new Office(db,mode,store,OFFICE_QUERIES,160,()=>time);
  office.telegram = mode==="live";
  office.start();
  deps.paused = () => office.stopped();
  const notify = vi.fn(async (id:number) => { store.setMessageId(id,51); });
  const reviews = new Reviews(db,store,deps,notify,now);
  const accept = (data:unknown=sample) => {
    const job = office.discovery.claim()!;
    expect(office.discovery.finish(job.id,data)).toBe(true);
    time+=4000;
    return job;
  };
  return {office,db,deps,parse,store,notify,reviews,accept,advance:(ms:number) => { time+=ms; }};
}

describe("office discovery",()=>{
  it("retains both manual Stop and running state across a disk reopen",()=>{
    const path = join(mkdtempSync(join(tmpdir(),"office-restart-")),"test.db");
    function launch(){
      const db = openDb(path);
      return new Office(db,"pilot",new LeadStore(db),OFFICE_QUERIES,160,()=>at);
    }
    const a = launch();
    expect(a.stopped()).toBe(true);
    a.start();
    const first = a.discovery.claim()!;
    a.db.close();
    const b = launch();
    expect(b.stopped()).toBe(false);
    expect(b.discovery.claim()).toBeUndefined();
    b.stop();
    expect(b.discovery.finish(first.id,sample)).toBe(true);
    b.db.close();
    const c = launch();
    expect(c.discovery.claim()).toBeUndefined();
    expect(c.status()).toMatchObject({running:false,completed:1,backlog:1});
    c.db.close();
  });

  it("counts each attempted search, never overlaps and resumes after the rolling allowance",()=>{
    const {office,advance}=setup();
    const queries = new Set<string>();
    for(let i=0;i<TARGET;i++){
      const job=office.discovery.claim()!;
      queries.add(job.query);
      expect(office.discovery.claim()).toBeUndefined();
      expect(office.discovery.finish(job.id,{status:"ok",posts:[]})).toBe(true);
      expect(office.discovery.finish(job.id,sample)).toBe(false);
      if(i<TARGET-1) advance(WINDOW/TARGET);
    }
    expect(queries.size).toBe(500);
    expect(office.discovery.requestSearch()).toContain("allowance");
    expect(office.discovery.claim()).toBeUndefined();
    advance(WINDOW/TARGET);
    const next=office.discovery.claim()!;
    expect(next.wide).toBe(false);
    expect(next.query).toBe(OFFICE_QUERIES[0]!.query);
  });

  it("deduplicates imported and new posts across overlapping queries, preserving provenance",()=>{
    const {store,accept,office,db}=setup();
    store.savePost({...post,id:"123456789123456789"});
    accept();
    accept();
    expect(office.status()).toMatchObject({attempts:2,completed:2,backlog:0});
    expect(db.prepare("SELECT count(*) n FROM office_matches").get()?.n).toBe(2);
    const newer = {status:"ok",posts:[{...post,url:post.url.replace("12345","67890")}]};
    accept(newer);
    accept(newer);
    expect(office.status().unique).toBe(1);
  });

  it("keeps malformed results pending and pauses once on verification",()=>{
    const {office,accept,db}=setup();
    office.notify=vi.fn(async()=>{});
    accept({status:"ok",posts:[{...post,url:"https://example.com/feed"}]});
    accept({status:"verification"});
    office.hold("Another check");
    expect(office.notify).toHaveBeenCalledTimes(1);
    expect(office.stopped()).toBe(true);
    expect(db.prepare("SELECT count(*) n FROM office_queries WHERE covered IS NOT NULL").get()?.n).toBe(0);
    expect(office.discovery.claim()).toBeUndefined();
  });

  it("pauses on repeated unreadable pages instead of treating them as empty",()=>{
    const {office,accept}=setup();
    for(let i=0;i<3;i++) accept({status:"incomplete"});
    expect(office.status()).toMatchObject({completed:0,attempts:3,running:false});
  });

  it("does not start live searches until pending Telegram commands are checked",()=>{
    const {office}=setup();
    office.telegram=false;
    expect(office.discovery.claim()).toBeUndefined();
    office.stop();
    office.telegram=true;
    expect(office.discovery.claim()).toBeUndefined();
    office.start();
    expect(office.discovery.claim()).toBeDefined();
  });

  it("keeps a timed out search unconfirmed and refuses a late result",()=>{
    const {office,advance}=setup();
    const first=office.discovery.claim()!;
    advance(91_000);
    const next=office.discovery.claim()!;
    expect(next.id).not.toBe(first.id);
    expect(office.discovery.finish(first.id,sample)).toBe(false);
    expect(office.status()).toMatchObject({completed:0,attempts:2});
  });
});

describe("office review",()=>{
  it("uses one Haiku call for an implicit need, with no draft or notification",async()=>{
    const {accept,parse,reviews,store,notify,office}=setup([{parsed_output:{decision:"opportunity",reason:"order tracking"}}]);
    accept({status:"ok",posts:[{...post,text:"We’ve outgrown Excel and are comparing ways to track orders."}]});
    await reviews.step();
    await reviews.step();
    expect(await reviews.step()).toBe(false);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(store.recentProspects()).toMatchObject([{reason:"order tracking"}]);
    expect(office.status().prospects).toBe(1);
    expect(notify).not.toHaveBeenCalled();
  });
  it("preserves approved model results through delivery failure and retry",async()=>{
    const {accept,parse,reviews,notify,office,advance,db}=setup();
    accept(); accept();
    notify.mockRejectedValueOnce(new Error("offline"));
    for(let i=0;i<5;i++) await reviews.step();
    expect(office.status().backlog).toBe(1);
    advance(31_000);
    await reviews.step();
    expect(office.status()).toMatchObject({leads:1,backlog:0});
    expect(parse).toHaveBeenCalledTimes(3);
    expect(db.prepare("SELECT count(*) n FROM drafts").get()?.n).toBe(1);
    expect(notify).toHaveBeenLastCalledWith(1);
    expect(office.status().weeklySpend).toBeGreaterThan(0);
  });
  it("scores a budgeted project directly, even with experience requirements",async()=>{
    const {accept,reviews,parse,notify}=setup([scored,draft]);
    accept({status:"ok",posts:[{...post,text:"Seeking freelancers with 4+ years of experience for a WordPress site. Estimated budget $1000."}]});
    for(let i=0;i<4;i++) await reviews.step();
    expect(parse).toHaveBeenCalledTimes(2);
    expect(parse.mock.calls[0]![0].model).toContain("opus");
    expect(notify).toHaveBeenCalledOnce();
  });
  it("holds incoming items on budget pacing without dropping the next post",async()=>{
    const {accept,db,reviews,parse,office}=setup();
    db.prepare("INSERT INTO claude_spend(month,at,model,purpose,cost_usd) VALUES(?,?,?,?,?)")
      .run("2026-12",new Date(at).toISOString(),"test","gate",159);
    accept();
    await reviews.step();
    expect(await reviews.step()).toBe(false);
    expect(office.status().backlog).toBe(1);
    expect(parse).not.toHaveBeenCalled();
  });
  it("rechecks a Stop that arrived while another paid request was active",async()=>{
    const {office,deps,parse}=setup();
    const first=triagePost(deps,samplePost);
    const next=triagePost(deps,samplePost);
    await Promise.resolve();
    office.stop();
    await first;
    await expect(next).rejects.toThrow("paused");
    expect(parse).toHaveBeenCalledOnce();
  });
});

it("serves a protected dashboard and a separate authenticated discovery channel",async()=>{
  const {office}=setup([buyer],"pilot");
  const token = "k".repeat(32);
  const server=officeServer(office,token).listen(0,"127.0.0.1");
  await once(server,"listening");
  try {
    const base="http://127.0.0.1:"+(server.address() as {port:number}).port;
    const root=await fetch(base);
    expect(await root.text()).not.toContain("__NONCE__");
    const headers={cookie:root.headers.get("set-cookie")!.split(";")[0]!,"X-Office-Control":"1"};
    expect((await fetch(base+"/status")).status).toBe(403);
    expect((await fetch(base+"/stop",{method:"POST",headers:{...headers,origin:"https://outside.test"}})).status).toBe(403);
    expect((await fetch(base+"/stop",{method:"POST",headers})).status).toBe(200);
    const auth={Authorization:"Bearer "+token};
    const claim=()=>fetch(base+"/discovery/next",{method:"POST",headers:auth});
    expect((await fetch(base+"/discovery/next",{method:"POST",headers})).status).toBe(401);
    expect(await (await claim()).json()).toMatchObject({running:false});
    await fetch(base+"/start",{method:"POST",headers});
    const {job}=await (await claim()).json() as {job:{id:string}};
    const finish=()=>fetch(base+"/discovery/"+job.id,{method:"POST",headers:auth,body:JSON.stringify(sample)});
    expect((await finish()).status).toBe(200);
    expect((await finish()).status).toBe(409);
    expect(await (await fetch(base+"/status",{headers})).json()).toMatchObject({
      browser:true,unique:1,completed:1,samples:[{author:post.authorName,url:post.url,excerpt:post.text}]
    });
  } finally {server.close();}
});
