import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const src = readFileSync(new URL("../Model.js", import.meta.url), "utf8").replace(".pragma library", "");
const M = new Function(src + "; return { parseSysfs, hasPointerMotion, fromUpower, pick, isCharging, light, evaluate, parseThemeColors };")();
const cfg = { low: 20, critical: 10, rearmMargin: 2, notifyFull: true };
const r = (capacity, status = "Discharging") => ({ capacity, status, model: "G305" });

function run(seq) {
  let flags = null; const sent = [];
  for (const reading of seq) { const res = M.evaluate(flags, reading, cfg); flags = res.flags; sent.push(res.send.join(",")); }
  return sent;
}

const pickFrom = (out, up = []) => M.pick(M.parseSysfs(out), M.fromUpower(up));
const G305 = "hidpp_battery_0\t1943,\t23\tCharging\tG305 X SUPERLIGHT\n";
const KEYBOARD = "hidpp_battery_1\t0,\t80\tDischarging\tMX Keys\n";

test("parse reads hidpp and hid batteries, cleans values, drops bad rows", () => {
  assert.deepEqual(M.parseSysfs(""), []);
  assert.deepEqual(M.parseSysfs("hidpp_battery_0\t1943,\t\tDischarging\tX\n"), []);
  assert.deepEqual(M.parseSysfs("BAT0\t\t50\tDischarging\tLaptop\n"), []);
  assert.deepEqual(M.parseSysfs(G305), [{ name: "hidpp_battery_0", source: "hidpp", mouse: true, capacity: 23, status: "Charging", model: "G305 X SUPERLIGHT" }]);
  const odd = M.parseSysfs("hid-aa:bb:cc:dd:ee:ff-battery\t3,\t150\tWeird\t<img src=x>\n")[0];
  assert.equal(odd.source, "hid"); assert.equal(odd.capacity, 100); assert.equal(odd.status, "Unknown"); assert.equal(odd.model, "img src=x");
});

test("pointer motion needs REL_X and REL_Y on some input", () => {
  assert.equal(M.hasPointerMotion("1943,"), true);           // G305
  assert.equal(M.hasPointerMotion("0 1943,"), true);         // multi-word
  assert.equal(M.hasPointerMotion("0,1903,"), true);         // second input is the mouse
  assert.equal(M.hasPointerMotion("0,"), false);             // keyboard
  assert.equal(M.hasPointerMotion("1040,"), false);          // wheel only
  assert.equal(M.hasPointerMotion(""), false);               // no inputs (stylus, absolute)
});

test("a Logitech keyboard on the same receiver never wins", () => {
  assert.equal(pickFrom(KEYBOARD + G305).model, "G305 X SUPERLIGHT");
  assert.equal(pickFrom(KEYBOARD), null);
});

test("hidpp wins over a generic HID mouse, which wins over UPower", () => {
  const hid = "hid-11:22:33:44:55:66-battery\t103,\t70\tDischarging\tBT Mouse\n";
  const up = [{ nativePath: "/org/bluez/hci0/dev_AA", isMouse: true, percentage: 0.5, status: "Discharging", model: "UP Mouse" }];
  assert.equal(pickFrom(hid + G305, up).source, "hidpp");
  assert.equal(pickFrom(hid, up).source, "hid");
  const u = pickFrom("", up);
  assert.equal(u.source, "upower"); assert.equal(u.capacity, 50); assert.equal(u.model, "UP Mouse");
});

test("UPower: only mice, and not one already read from sysfs", () => {
  assert.equal(pickFrom("", [{ nativePath: "x", isMouse: false, percentage: 0.5, model: "Kbd" }]), null);
  assert.equal(pickFrom("", [{ nativePath: "x", isMouse: true, percentage: NaN, model: "M" }]), null);
  const keyboardSysfs = "hidpp_battery_1\t0,\t80\tDischarging\tMX Keys\n";
  // Same device in both: sysfs says not a mouse, so UPower's copy is skipped too.
  assert.equal(pickFrom(keyboardSysfs, [{ nativePath: "/sys/x/hidpp_battery_1", isMouse: true, percentage: 0.8 }]), null);
  assert.equal(pickFrom("", [{ nativePath: "/org/bluez/dev", isMouse: true, percentage: 1, model: "" }]).model, "Mouse");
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
