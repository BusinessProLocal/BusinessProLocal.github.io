// TrueWrench v4 checks (12/17, Tom): odometer/VIN photo reading rules, miles can't go down, tool links.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../truewrench/checks.js");

test("odometer: typed miles found in the photo = match", () => {
  assert.equal(C.odometerCheck("ODO 87,412 mi\nTRIP A 312.4", 87412, true).result, "match");
  assert.equal(C.odometerCheck("087412", "87412", true).result, "match");
});
test("odometer: a laptop picture (no numbers) is kicked back", () => {
  assert.equal(C.odometerCheck("", 87412, true).result, "nodigits");
  assert.equal(C.odometerCheck("Dell  ESC  F2", 87412, true).result, "nodigits");
});
test("odometer: numbers that don't match what was typed", () => {
  const r = C.odometerCheck("ODO 87412", 78412, true);
  assert.equal(r.result, "nomatch");
  assert.deepEqual(r.seen, ["87412"]);
});
test("odometer: reader couldn't run = unread, never blocks", () => {
  assert.equal(C.odometerCheck("", 87412, false).result, "unread");
});
test("miles can't go down: last known miles for the same vehicle only", () => {
  const jobs = [
    { id: "a", vin: "5J8YD7H52LL000001", vehicle: "2020 Acura MDX", startMiles: 80000, endMiles: 80012 },
    { id: "b", vin: "", vehicle: "2012 GMC Sierra", startMiles: 150000, endMiles: 150010 },
    { id: "c", vin: "5J8YD7H52LL000001", vehicle: "2020 Acura MDX", startMiles: 87400, endMiles: null },
  ];
  assert.equal(C.lastKnownMiles(jobs, C.keyOf({ vin: "5J8YD7H52LL000001" }), "zzz"), 87400);
  assert.equal(C.lastKnownMiles(jobs, C.keyOf({ vin: "5J8YD7H52LL000001" }), "c"), 80012);
  assert.equal(C.lastKnownMiles(jobs, C.keyOf({ vehicle: "2012 GMC Sierra" }), "x"), 150010);
  assert.equal(C.lastKnownMiles([], "vin:X", "x"), null);
});
test("VIN check digit", () => {
  assert.equal(C.vinCheckDigitOk("1M8GDM9AXKP042788"), true);  // standard textbook example
  assert.equal(C.vinCheckDigitOk("1M8GDM9A1KP042788"), false);
  assert.equal(C.vinCheckDigitOk("1M8GDM9AXKP04278"), false);  // 16 characters
});
test("VIN: found in messy reader text (O for 0, spaces) and matched to the car on file", () => {
  const text = "VEHICLE IDENT NO\n1M8GDM9AXKP O42788\nMFD BY";
  assert.ok(C.findVins(text).includes("1M8GDM9AXKP042788"));
  assert.equal(C.vinCheck(text, "1M8GDM9AXKP042788", true).result, "match");
});
test("VIN: a different car's VIN is flagged; nothing readable = noread; no signal = unread", () => {
  assert.equal(C.vinCheck("1M8GDM9AXKP042788", "5YJSA1E26HF000001", true).result, "other");
  assert.equal(C.vinCheck("glare glare", "1M8GDM9AXKP042788", true).result, "noread");
  assert.equal(C.vinCheck("", "1M8GDM9AXKP042788", false).result, "unread");
});
test("tools: Amazon search link per tool, and tools used before on the same job", () => {
  assert.match(C.amazonLink("10mm socket"), /^https:\/\/www\.amazon\.com\/s\?k=10mm%20socket/);
  if (!C.AMAZON_TAG) assert.doesNotMatch(C.amazonLink("x"), /tag=/);
  const jobs = [
    { id: "1", title: "Transmission fluid change", tools: ["fluid pump", "drain pan"] },
    { id: "2", title: "transmission  fluid change!", tools: ["drain pan", "3/8 ratchet"] },
    { id: "3", title: "Oil change", tools: ["oil filter wrench"] },
  ];
  assert.deepEqual(C.toolsUsedBefore(jobs, "Transmission fluid change", "9"), ["drain pan", "fluid pump", "3/8 ratchet"]);
});
test("safety reminder covers the five things Tom listed", () => {
  const all = C.SAFETY.join(" ").toLowerCase();
  for (const w of ["cool", "jack stands", "chocks", "battery", "glasses"]) assert.ok(all.includes(w), w);
});
