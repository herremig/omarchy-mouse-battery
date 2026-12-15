.pragma library

// Thresholds live in BarWidget.qml; these are the pure rules, tested in tests/.

// Where a mouse battery can come from, most specific first.
var SOURCES = ["hidpp", "hid", "upower"]

// Parse the reader's output: one line per power_supply device it found,
// "name\trel\tcapacity\tstatus\tmodel_name", where rel is the
// capabilities/rel of each of the device's inputs, joined by ",".
// Returns rows; a row without a valid capacity is dropped.
function parseSysfs(output) {
  var rows = []
  var lines = String(output || "").split("\n")
  for (var i = 0; i < lines.length && rows.length < 16; i++) {
    var parts = lines[i].split("\t")
    if (parts.length < 5) continue
    var name = String(parts[0])
    var source = /^hidpp_battery_\d+$/.test(name) ? "hidpp" : /^hid-[0-9A-Za-z:._-]+-battery$/.test(name) ? "hid" : ""
    if (!source) continue
    var capacity = cleanCapacity(parts[2])
    if (capacity === null) continue
    rows.push({ name: name, source: source, mouse: hasPointerMotion(parts[1]),
                capacity: capacity, status: cleanStatus(parts[3]), model: cleanModel(parts[4]) })
  }
  return rows
}

// True when any input's capabilities/rel has REL_X and REL_Y: a mouse or
// trackball moves relatively. Keyboards have no REL_X/REL_Y; tablets,
// touchscreens and touchpads report absolute positions instead.
// capabilities/rel is hex words, most significant first: "1943" or "0 1943".
function hasPointerMotion(relList) {
  var inputs = String(relList || "").split(",")
  for (var i = 0; i < inputs.length; i++) {
    var words = inputs[i].trim().split(/\s+/)
    var last = words[words.length - 1]
    if (!/^[0-9a-fA-F]{1,16}$/.test(last)) continue
    if ((parseInt(last.slice(-2), 16) & 3) === 3) return true
  }
  return false
}

// Rows from UPower devices, already reduced by the widget to plain objects
// { nativePath, isMouse, percentage (0-1), status, model }.
function fromUpower(devices) {
  var rows = []
  for (var i = 0; i < (devices || []).length && rows.length < 16; i++) {
    var d = devices[i]
    if (!d || !d.isMouse) continue
    var capacity = cleanCapacity(Number(d.percentage) * 100)
    if (capacity === null) continue
    var path = String(d.nativePath || "")
    rows.push({ name: path.slice(path.lastIndexOf("/") + 1), source: "upower", mouse: true,
                capacity: capacity, status: cleanStatus(d.status), model: cleanModel(d.model) })
  }
  return rows
}

// The mouse to show: the first mouse among the sysfs rows (Logitech HID++
// before generic HID), else UPower's, skipping a UPower device that is one
// of the sysfs ones. Non-mice (a Logitech keyboard on the same receiver, a
// stylus) never count. null when there is no mouse.
function pick(sysfsRows, upowerRows) {
  var seen = {}
  var all = (sysfsRows || []).slice()
  for (var i = 0; i < all.length; i++) seen[all[i].name] = true
  for (var j = 0; j < (upowerRows || []).length; j++) if (!seen[upowerRows[j].name]) all.push(upowerRows[j])
  var best = null
  for (var k = 0; k < all.length; k++) {
    var row = all[k]
    if (!row.mouse) continue
    if (!best || SOURCES.indexOf(row.source) < SOURCES.indexOf(best.source)) best = row
  }
  return best
}

function cleanCapacity(value) {
  if (value === "" || value === null || value === undefined) return null
  var n = Number(value)
  if (!isFinite(n)) return null
  return Math.max(0, Math.min(100, Math.round(n)))
}

function cleanModel(value) {
  return String(value || "").replace(/[\x00-\x1f\x7f<>&]/g, "").trim().slice(0, 64) || "Mouse"
}

function cleanStatus(value) {
  var s = String(value || "").trim()
  return ["Charging", "Discharging", "Full", "Not charging"].indexOf(s) >= 0 ? s : "Unknown"
}

// The driver's status is the only charging signal (online is unreliable and is
// ignored). "Full" counts as on the cable.
function isCharging(status) {
  return status === "Charging" || status === "Full"
}

// Traffic light for the bar icon: green at or above `green`, red below `red`,
// amber in between.
function light(capacity, green, red) {
  if (capacity < red) return "red"
  if (capacity < green) return "amber"
  return "green"
}

// The theme's named colours from its colors.toml ("green = \"#9ece6a\"").
var THEME_COLORS = ["red", "yellow", "green"]
function parseThemeColors(text) {
  var out = {}
  var lines = String(text || "").slice(0, 65536).split("\n")
  for (var i = 0; i < lines.length; i++) {
    var m = /^\s*([a-z_]+)\s*=\s*"(#[0-9A-Fa-f]{6})"\s*$/.exec(lines[i])
    if (m && THEME_COLORS.indexOf(m[1]) !== -1) out[m[1]] = m[2]
  }
  return out
}

// Decide which alerts to send for a new reading. Alerts follow the charge
// alone, not the status, so a wrong "Charging" can't swallow a warning; each
// fires once per drop below its threshold and re-arms only once the charge is
// back above threshold + rearmMargin (so a reading wobbling 19/20/19 can't
// repeat it). Returns { flags, send: [kind...] }.
function evaluate(prev, reading, cfg) {
  var flags = {
    lowSent: !!(prev && prev.lowSent),
    criticalSent: !!(prev && prev.criticalSent),
    lastStatus: prev ? prev.lastStatus || "" : ""
  }
  var send = []
  if (!reading) return { flags: flags, send: send }
  var c = reading.capacity
  var margin = cfg.rearmMargin || 0

  if (c < cfg.critical) {
    if (!flags.criticalSent) send.push("critical")
    flags.criticalSent = true
    flags.lowSent = true
  } else if (c < cfg.low) {
    if (!flags.lowSent) send.push("low")
    flags.lowSent = true
  }
  if (c >= cfg.critical + margin) flags.criticalSent = false
  if (c >= cfg.low + margin) flags.lowSent = false

  if (cfg.notifyFull && reading.status === "Full" && flags.lastStatus === "Charging") send.push("full")
  flags.lastStatus = reading.status
  return { flags: flags, send: send }
}
