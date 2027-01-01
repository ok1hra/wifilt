#!/usr/bin/env node
"use strict";
// The part of DESIGN.md that needs no browser: colours, type sizes, radii,
// shadows and breakpoints come from data/ui.css.
//   node tools/design-lint.js [file ...]      default: every sheet and page
// A line that has a reason to differ says so:  /* raw: why */
// A whole block: /* raw-begin: why */ ... /* raw-end */
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");

const WIDTHS = {max: ["671", "1055"], min: ["672", "1056", "1312"]};
const TYPE = /^(0|1em|100%|inherit|unset|calc\(.*var\(--j?zoom\).*|max\(.*|clamp\(.*|var\(--.*|\.?\d*\.?\d+em)$/;

function lint(file) {
  const out = [], page = /\.html$/.test(file);
  let css = fs.readFileSync(file, "utf8");
  if (page) css = css.replace(/^[\s\S]*?(?=<style|$)|<\/style>[\s\S]*?(?=<style|$)/g, m => m.replace(/[^\n]/g, ""));
  const skip = new Set();
  let block = false;
  css.split("\n").forEach((l, i) => {
    if (l.includes("raw-begin:")) block = true;
    if (block || /raw: /.test(l)) skip.add(i + 1);
    if (l.includes("raw-end")) block = false;
  });
  const text = css.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, " "));
  const hit = (at, rule, what) => { const line = text.slice(0, at).split("\n").length;
    if (!skip.has(line)) out.push({file: path.relative(ROOT, file), line, rule, what}); };
  const each = (re, fn) => { for (const m of text.matchAll(re)) fn(m); };
  if (path.basename(file) !== "ui.css") {
    // Black and white with alpha are shades of what lies under them, not colours.
    each(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])/gi, m => { if (/^#(000|fff)[0-9a-f]?$/i.test(m[0]) || /var\(--[\w-]+,\s*$/.test(text.slice(0, m.index).slice(-60))) return; hit(m.index, "colour", m[0]); });
    each(/box-shadow:\s*([^;}]+)/g, m => { if (!/var\(--shadow|none|inset|^0 0 0 /.test(m[1]) && !/^0 0 /.test(m[1])) hit(m.index, "shadow", m[1].trim()); });
  }
  each(/font-size:\s*([^;}!]+)/g, m => { if (!TYPE.test(m[1].trim())) hit(m.index, "type", m[1].trim()); });
  each(/border(?:-[a-z]+)*-radius:\s*([^;}!]+)/g, m => { for (const v of m[1].trim().split(/\s+/)) if (!/^(0|50%|inherit|var\(--r-.*|[1-3]px)$/.test(v)) hit(m.index, "radius", v); });
  each(/@media[^{]*/g, m => { for (const w of m[0].matchAll(/(max|min)-width:\s*(\d+)px/g)) if (!WIDTHS[w[1]].includes(w[2])) hit(m.index, "breakpoint", w[0]); });
  return out;
}

const dirs = [path.join(ROOT, "data")];
const addons = path.join(ROOT, "addons");
if (fs.existsSync(addons)) for (const n of fs.readdirSync(addons)) if (fs.existsSync(path.join(addons, n, "data"))) dirs.push(path.join(addons, n, "data"));
const files = process.argv.length > 2 ? process.argv.slice(2).map(f => path.resolve(f))
  : dirs.flatMap(d => fs.readdirSync(d).filter(f => /\.(css|html)$/.test(f)).map(f => path.join(d, f)));
const found = files.flatMap(lint);
for (const f of found) console.log(`${f.file}:${f.line}  ${f.rule}  ${f.what}`);
console.log(found.length ? `${found.length} values that are not from data/ui.css (DESIGN.md)` : `design-lint: ${files.length} files, clean`);
process.exit(found.length ? 1 : 0);
