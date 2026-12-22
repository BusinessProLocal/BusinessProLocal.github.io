// 12/22 (Tom): on phones the gold "Live in 48 hrs" sticker sits right under the $199 one,
// and the headline has to start below it, never behind it.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

test("phones: the headline starts below the gold sticker", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const badge = html.match(/max-width:1000px\)\{\.price-badge\.live-badge\{top:(\d+)px;right:[\d.]+px;width:(\d+)px/g).pop();
  const [, top, width] = badge.match(/top:(\d+)px;right:[\d.]+px;width:(\d+)px/);
  const room = Number(html.match(/padding-top:max\(calc\(56\.3vw - 40px\),(\d+)px\)/)[1]);
  assert.ok(room >= Number(top) + Number(width) + 10, `headline at ${room}px, sticker ends at ${Number(top) + Number(width)}px`);
});
