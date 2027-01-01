#!/usr/bin/env node
"use strict";
// Smaller CSS for the flash image: comments and the spaces that mean nothing.
//   node tools/minify-css.js in.css out.css
// gzip-assets.sh runs it on the way into the .gz, so there is no second copy
// that could go stale. Nothing is rewritten: the rules stay as they were typed.
const fs = require("fs");

function minify(css) {
  const kept = [];
  const keep = s => "\u0001" + (kept.push(s) - 1) + "\u0002";
  return css
    .replace(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\((?!\s*["'])[^)]*\)/g,
      m => m.startsWith("/*") ? " " : keep(m))
    .replace(/\s+/g, " ")
    .replace(/ ?([{};,]) ?/g, "$1")
    .replace(/: /g, ":")
    .replace(/;+}/g, "}")
    .trim()
    .replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]);
}

module.exports = {minify};
if (require.main === module) {
  const [, , input, output] = process.argv;
  if (!output) { console.error("usage: minify-css.js in.css out.css"); process.exit(2); }
  fs.writeFileSync(output, minify(fs.readFileSync(input, "utf8")));
}
