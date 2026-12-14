import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { z } from "zod";
import type { Office } from "./controller.js";

const dashboard = readFileSync(new URL("./dashboard.html",import.meta.url),"utf8");
const resolution = z.object({id:z.number().int().positive(),decision:z.enum(["sent","retry","cancel"])});

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    if ((size+=part.length)>2_000_000) throw new Error("Oversize request");
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function officeServer(office: Office, key: string) {
  if (key.length < 32) throw new Error("A discovery key is required");
  const token = Buffer.from("Bearer "+key);
  const cookie = "office="+randomBytes(32).toString("hex");
  return createServer(async (req,res) => {
    const host = "127.0.0.1:"+req.socket.localPort;
    const path = req.url ?? "";
    const post = req.method === "POST";
    const get = req.method === "GET";
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    const reply = (status:number, value:unknown = {}) => {
      res.writeHead(status,{"Content-Type":"application/json"});
      res.end(JSON.stringify(value));
    };
    if (req.headers.host!==host) return reply(403);
    const origin = req.headers.origin;
    try {
      if (path.startsWith("/discovery/")) {
        if (origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return reply(403);
        const auth = Buffer.from(req.headers.authorization ?? "");
        if (token.length!==auth.length || !timingSafeEqual(token,auth)) return reply(401);
        office.browserSeen();
        if (get && path==="/discovery/check") return reply(200,{running:!office.stopped()});
        if (post && path==="/discovery/next") {
          const job = office.discovery.claim();
          return reply(200,{job,running:!office.stopped(),waitMs:500});
        }
        const result = /^\/discovery\/([a-f0-9-]{36})$/.exec(path);
        if (!post || !result) return reply(404);
        return reply(office.discovery.finish(result[1]!,await body(req)) ? 200 : 409);
      }

      if (origin && origin!=="http://"+host) return reply(403);
      if (get && path==="/") {
        const nonce = randomBytes(24).toString("base64");
        res.writeHead(200,{
          "Content-Type":"text/html; charset=utf-8",
          "Set-Cookie":cookie+"; Path=/; HttpOnly; SameSite=Strict",
          "Content-Security-Policy":`default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
        });
        res.end(dashboard.replaceAll("__NONCE__",nonce));
        return;
      }
      if (!req.headers.cookie?.split(/; */).includes(cookie) || req.headers["x-office-control"]!=="1") return reply(403);
      if (post && path==="/start") office.start();
      else if (post && path==="/stop") office.stop();
      else if (post && path==="/resolve") {
        const data = resolution.safeParse(await body(req));
        if (!data.success) return reply(400);
        if (!office.queue.resolveHold(data.data.id,data.data.decision)) return reply(409);
      } else if (!(get && path==="/status")) return reply(404);
      return reply(200,office.status());
    } catch (error) {
      if (error instanceof SyntaxError) return reply(400);
      console.error("Local request failed",error instanceof Error ? error.name : "error");
      return reply(500);
    }
  });
}
