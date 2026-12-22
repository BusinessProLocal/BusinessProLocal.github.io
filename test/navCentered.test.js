// 12/22 (Tom): the ☰ pushed the logo and nav links off center on phones.
// Whatever room the ☰ gets on the left, the right side must get the same.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

for (const file of ["index.html", "why-us/index.html", "website-check/index.html", "css/white.css"]) {
  test(`nav bar has the same room on both sides: ${file}`, () => {
    const css = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    const rules = css.match(/nav\.site-nav\{[^}]*padding-(?:left|right):[^}]*\}/g) || [];
    assert.ok(rules.length, "no ☰ spacing rule found");
    for (const rule of rules) {
      const left = (rule.match(/padding-left:([^;}]+)/) || [])[1];
      const right = (rule.match(/padding-right:([^;}]+)/) || [])[1];
      assert.strictEqual(left, right, rule);
    }
  });
}
