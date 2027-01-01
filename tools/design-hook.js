#!/usr/bin/env node
"use strict";
// Claude Code hook (.claude/settings.json) that keeps the DESIGN.md workflow:
//   PreToolUse  Edit|Write  a page or sheet: refused until DESIGN.md was read
//   PostToolUse Read        DESIGN.md: remembers that it was
//   PostToolUse Edit|Write  a page or sheet: runs design-lint on it
//   Stop                    pages changed, design-check not run since: says so once
// Notes are kept per session in build/design-hook/.
const fs = require("fs"), path = require("path"), {spawnSync} = require("child_process");
const ROOT = path.join(__dirname, ".."), DIR = path.join(ROOT, "build/design-hook");
const STAMP = path.join(ROOT, "build/design-check/.last-run");

const input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
const note = k => path.join(DIR, String(input.session_id || "x").replace(/[^\w-]/g, "") + "." + k);
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch (_) { return 0; } };
const touch = f => { fs.mkdirSync(DIR, {recursive: true}); fs.writeFileSync(f, ""); };
const file = path.resolve(ROOT, input.tool_input?.file_path || ".");
const isPage = /^(addons\/[^/]+\/)?data\/[^/]+\.(css|html)$/.test(path.relative(ROOT, file));
const block = text => { console.error(text); process.exit(2); };

switch (input.hook_event_name) {
  case "PreToolUse":
    if (isPage && !mtime(note("read"))) block("Read DESIGN.md first (skill wifilt-design), then repeat this edit.");
    break;
  case "PostToolUse":
    if (input.tool_name === "Read") { if (file === path.join(ROOT, "DESIGN.md")) touch(note("read")); break; }
    if (!isPage) break;
    touch(note("dirty"));
    { const r = spawnSync("node", [path.join(__dirname, "design-lint.js"), file], {encoding: "utf8"});
      if (r.status === 1) block(r.stdout); }
    break;
  case "Stop":
    if (!input.stop_hook_active && mtime(note("dirty")) > mtime(STAMP))
      block("Pages were changed and not checked since. Run tools/design-check.sh <page>, look at the pictures, fix what is wrong.");
}
