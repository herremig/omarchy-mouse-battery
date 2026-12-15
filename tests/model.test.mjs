import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const src = readFileSync(new URL("../Model.js", import.meta.url), "utf8").replace(".pragma library", "");
const M = new Function(src + "; return { parse, isCharging, light, evaluate, parseThemeColors };")();
const cfg = { low: 20, critical: 10, rearmMargin: 2, notifyFull: true };
const r = (capacity, status = "Discharging") => ({ capacity, status, model: "G305" });

function run(seq) {
  let flags = null; const sent = [];
  for (const reading of seq) { const res = M.evaluate(flags, reading, cfg); flags = res.flags; sent.push(res.send.join(",")); }
  return sent;
}

test("parse picks the first valid device and returns null with none", () => {
  assert.equal(M.parse(""), null);
  assert.equal(M.parse("\tDischarging\tX\n"), null);
  assert.deepEqual(M.parse("23\tCharging\tG305 X SUPERLIGHT\n"), { capacity: 23, status: "Charging", model: "G305 X SUPERLIGHT" });
  assert.equal(M.parse("150\tWeird\t<img src=x>\n").capacity, 100);
  assert.equal(M.parse("50\tWeird\t<img src=x>\n").status, "Unknown");
  assert.equal(M.parse("50\tFull\t<img src=x>\n").model, "img src=x");
});

test("traffic light: green from 50, amber 20-49, red below 20", () => {
  assert.equal(M.light(100, 50, 20), "green");
  assert.equal(M.light(50, 50, 20), "green");
  assert.equal(M.light(49, 50, 20), "amber");
  assert.equal(M.light(20, 50, 20), "amber");
  assert.equal(M.light(19, 50, 20), "red");
  assert.equal(M.light(0, 50, 20), "red");
});

test("theme colours: only valid named hex colours", () => {
  assert.deepEqual(M.parseThemeColors('green = "#9ece6a"\nred = "#f7768e"\nyellow = "nope"\nblue = "#7aa2f7"\n'),
    { green: "#9ece6a", red: "#f7768e" });
});

test("each alert fires once per drop", () => {
  assert.deepEqual(run([r(21), r(19), r(18), r(19), r(9), r(8), r(5)]), ["", "low", "", "", "critical", "", ""]);
});

test("wobble around a threshold does not repeat the alert", () => {
  assert.deepEqual(run([r(19), r(20), r(19), r(21), r(19)]), ["low", "", "", "", ""]);
});

test("alerts re-arm after charging back above threshold + margin", () => {
  assert.deepEqual(run([r(19), r(22, "Charging"), r(19)]), ["low", "", "low"]);
  assert.deepEqual(run([r(9), r(12, "Charging"), r(9)]), ["critical", "", "critical"]);
});

test("starting already critical sends only the critical alert", () => {
  assert.deepEqual(run([r(5), r(15)]), ["critical", ""]);
});

test("a wrong Charging status does not swallow the low alert", () => {
  assert.deepEqual(run([r(21, "Charging"), r(19, "Charging")]), ["", "low"]);
});

test("full notification once when charging finishes", () => {
  assert.deepEqual(run([r(98, "Charging"), r(100, "Full"), r(100, "Full"), r(99)]), ["", "full", "", ""]);
  assert.deepEqual(run([r(100, "Full")]), [""]);
});

test("no reading keeps flags and sends nothing", () => {
  assert.deepEqual(run([r(19), null, r(19)]), ["low", "", ""]);
});
