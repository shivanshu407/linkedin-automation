import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect,it } from "vitest";
import { AppState,openDb } from "../db.js";
import { LeadStore } from "../leads/store.js";
import { samplePost,sampleScore } from "../leads/fixtures.js";
import { SendQueue } from "../sending/queue.js";
import { importSnapshot } from "./import.js";

it("copies only a reconciled snapshot and keeps drafts, job dependencies and spend intact",()=>{
  const folder=mkdtempSync(join(tmpdir(),"office-import-"));
  const source=join(folder,"source.db"), target=join(folder,"new.db");
  const db=openDb(source), state=new AppState(db), store=new LeadStore(db);
  const id=store.createLead({...samplePost,authorUrl:"https://www.linkedin.com/in/al/"},sampleScore,{comment:"hello",dm:"hi"});
  store.setStatus(id,"approved");
  db.prepare("INSERT INTO claude_spend(month,at,model,purpose,cost_usd) VALUES(?,?,?,?,?)").run("2026-12","2026-12-01","m","gate",1);
  const queue=new SendQueue(db,state);
  queue.enqueueLead(store.getLead(id)!);
  const job=queue.claimNext()!;
  expect(()=>importSnapshot(source,target)).toThrow("in-flight");
  queue.finish(job.id,true);
  expect(importSnapshot(source,target)).toMatchObject({drafts:1,send_jobs:3,leads:1,claude_spend:1});
  expect(()=>importSnapshot(source,target)).toThrow("unused");
  const out=openDb(target);
  expect(new AppState(out).get("office.mode")).toBe("stopped");
  expect(new AppState(out).get("sending_paused")).toBe("1");
  expect(state.get("office.mode")).toBeUndefined();
  expect(out.prepare("SELECT status,after_job_id FROM send_jobs ORDER BY id").all())
    .toEqual([{status:"sent",after_job_id:null},{status:"queued",after_job_id:1},{status:"queued",after_job_id:2}]);
  expect(out.prepare("SELECT cost_usd FROM claude_spend").get()?.cost_usd).toBe(1);
  out.close(); db.close();
});
