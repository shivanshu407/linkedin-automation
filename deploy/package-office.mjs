import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Package an allowlist only. A copied workspace could contain the GCP endpoint and production secrets.
const out = resolve("dist","Acceleret-Office-"+Date.now());
if (existsSync(out) || existsSync(out+".zip")) throw new Error("Choose an unused build path");
for (const dir of ["data","extension","discovery-extension","licenses"]) mkdirSync(join(out,dir),{recursive:true});
const result = await build({
  entryPoints:{office:"src/office/run.ts",restore:"src/office/backup-restore.ts",import:"src/office/import.ts"},
  bundle:true,platform:"node",format:"esm",target:"node24",outdir:out,metafile:true,
  banner:{js:'import {createRequire as makeRequire} from "node:module"; const require = makeRequire(import.meta.url);'},
  outExtension:{".js":".mjs"}, legalComments:"eof",
});
const packages = new Set(Object.keys(result.metafile.inputs).map(path =>
  path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean));
for (const pkg of packages) {
  const files=["LICENSE","LICENSE-MIT","LICENSE.md","LICENSE.txt"].filter(f => existsSync(join("node_modules",pkg,f)));
  // standardwebhooks publishes its MIT declaration and attribution only in package.json.
  if (pkg==="standardwebhooks" && !files.length) {
    const meta = JSON.parse(readFileSync("node_modules/standardwebhooks/package.json","utf8"));
    const terms = readFileSync("node_modules/zod/LICENSE","utf8").match(/Permission is hereby granted[\s\S]+$/);
    if (meta.license!=="MIT" || !terms) throw new Error("Verify standardwebhooks notices");
    writeFileSync(join(out,"licenses","standardwebhooks-LICENSE"),[meta.name,meta.author,meta.repository,meta.license,terms[0]].join("\n"));
    continue;
  }
  if (!files.length) throw new Error("Check license for "+pkg);
  for (const file of files) copyFileSync(join("node_modules",pkg,file),join(out,"licenses",pkg.replace("/","-")+"-"+file));
}
function copy(from,to=from) { copyFileSync(from,join(out,to)); }
for (const f of ["actions.js","background.js","manifest.json","popup.html","popup.js","runner.js"]) copy("extension/"+f);
for (const f of ["background.js","manifest.json","pair.html","pair.js","read.js"]) copy("discovery-extension/"+f);
copy("src/office/dashboard.html","dashboard.html");
copy("deploy/office-autostart.ps1","office-autostart.ps1");
copy("docs/office-pc.md","READ ME.txt");
copy(".env.example");
const launcher = [
  "@echo off",'cd /d "%~dp0"',
  "node -e \"if(!require('node:sqlite').DatabaseSync.prototype.serialize)process.exit(1)\"",
  "if errorlevel 1 (echo Install Node.js 24.18 or newer first. & pause & exit /b 1)",
  "node office.mjs --open","pause",
];
writeFileSync(join(out,"Start Pilot.cmd"),launcher.join("\r\n")+"\r\n");
execFileSync(join(process.env.SystemRoot,"System32","tar.exe"),["-a","-cf",out+".zip","-C",out,"."]);
console.log(out+".zip");
