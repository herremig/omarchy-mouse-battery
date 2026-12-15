.pragma library

// Thresholds live in BarWidget.qml; these are the pure rules, tested in tests/.

// Parse the reader's output: one line per hidpp_battery_* device,
// "capacity\tstatus\tmodel_name". Returns the first device with a valid
// capacity, or null when there is none (receiver unplugged, mouse off).
function parse(output) {
  var lines = String(output || "").split("\n")
  for (var i = 0; i < lines.length && i < 16; i++) {
    var parts = lines[i].split("\t")
    if (parts.length < 3) continue
    var capacity = Number(parts[0])
    if (parts[0] === "" || !isFinite(capacity)) continue
    capacity = Math.max(0, Math.min(100, Math.round(capacity)))
    var status = cleanStatus(parts[1])
    var model = String(parts[2]).replace(/[\x00-\x1f\x7f<>&]/g, "").trim().slice(0, 64)
    return { capacity: capacity, status: status, model: model || "Mouse" }
  }
  return null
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
