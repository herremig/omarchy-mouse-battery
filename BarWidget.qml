import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Services.UPower
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

BarWidget {
  id: root
  moduleName: "herremig.mouse-battery"

  // ---- Settings: change these to taste ------------------------------------
  readonly property int greenFrom: 50           // icon is green at or above this %
  readonly property int lowThreshold: 20        // icon turns red + notification below this % (amber in between)
  readonly property int criticalThreshold: 10   // critical notification below this %
  readonly property int rearmMargin: 2          // alerts re-arm once the charge is this far back above a threshold
  readonly property bool notifyWhenFull: true   // one notification when charging finishes
  readonly property int pollSeconds: 60
  // -------------------------------------------------------------------------

  // The latest reading, or null when no hidpp_battery_* device exists.
  property var reading: null
  // false stops polling (used to preview states with `omarchy agent look --set`).
  property bool live: true
  property date checkedAt: new Date()
  property bool popupOpen: false
  function close() { popupOpen = false }

  readonly property bool connected: reading !== null
  readonly property bool charging: connected && Model.isCharging(reading.status)
  readonly property string light: connected ? Model.light(reading.capacity, greenFrom, lowThreshold) : "green"

  // Traffic-light colours from the current theme's colors.toml, falling back
  // to the shell's accent, warning and urgent colours; they follow theme changes.
  property var themePalette: ({})
  readonly property color lightColor: light === "red" ? (themePalette.red || Commons.Color.urgent)
    : light === "amber" ? (themePalette.yellow || Commons.Color.warning)
    : (themePalette.green || Commons.Color.accent)

  FileView {
    id: themeColors
    path: Commons.Color.currentThemePath + "/colors.toml"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.themePalette = Model.parseThemeColors(text())
    onLoadFailed: root.themePalette = ({})
  }
  Connections {
    target: Commons.Color
    function onAccentChanged() { themeColors.reload() }
  }

  // Hidden, not an error, when there is no mouse.
  visible: connected
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  PersistentProperties {
    id: alerts
    reloadableId: "herremig-mouse-battery-alerts"
    property bool lowSent: false
    property bool criticalSent: false
    property string lastStatus: ""
  }

  function statusText(status) {
    if (status === "Charging") return strings.t("status.charging")
    if (status === "Discharging") return strings.t("status.discharging")
    if (status === "Full") return strings.t("status.full")
    return strings.t("status.unknown")
  }

  function sourceText(source) {
    if (source === "hidpp") return strings.t("source.hidpp")
    if (source === "hid") return strings.t("source.hid")
    return strings.t("source.upower")
  }

  // UPower's mice as plain objects for Model.fromUpower: Bluetooth mice that
  // report their battery through BlueZ show up only here.
  function upowerMice() {
    var out = []
    var devices = UPower.devices ? UPower.devices.values : []
    for (var i = 0; i < devices.length; i++) {
      var d = devices[i]
      if (!d || d.type !== UPowerDeviceType.Mouse || !d.isPresent) continue
      var st = d.state
      out.push({
        nativePath: d.nativePath,
        isMouse: true,
        percentage: d.percentage,
        status: st === UPowerDeviceState.Charging || st === UPowerDeviceState.PendingCharge ? "Charging"
          : st === UPowerDeviceState.FullyCharged ? "Full"
          : st === UPowerDeviceState.Discharging || st === UPowerDeviceState.PendingDischarge ? "Discharging"
          : "Unknown",
        model: d.model
      })
    }
    return out
  }

  function handleOutput(text) {
    root.reading = Model.pick(Model.parseSysfs(text), Model.fromUpower(root.upowerMice()))
    root.checkedAt = new Date()
    var result = Model.evaluate(
      { lowSent: alerts.lowSent, criticalSent: alerts.criticalSent, lastStatus: alerts.lastStatus },
      root.reading,
      { low: lowThreshold, critical: criticalThreshold, rearmMargin: rearmMargin, notifyFull: notifyWhenFull })
    alerts.lowSent = result.flags.lowSent
    alerts.criticalSent = result.flags.criticalSent
    alerts.lastStatus = result.flags.lastStatus
    for (var i = 0; i < result.send.length; i++) notify(result.send[i])
  }

  // Arguments go straight to notify-send, never through a shell.
  function notify(kind) {
    var model = root.reading.model
    var pct = Commons.I18n.formatNumber(root.reading.capacity)
    var args = ["notify-send", "--app-name=Mouse Battery", "--icon=input-mouse"]
    if (kind === "critical") {
      args.push("--urgency=critical", strings.t("notify.critical.title"), strings.t("notify.critical.body").arg(model).arg(pct))
    } else if (kind === "low") {
      args.push("--urgency=normal", strings.t("notify.low.title"), strings.t("notify.low.body").arg(model).arg(pct))
    } else {
      args.push("--urgency=low", strings.t("notify.full.title"), strings.t("notify.full.body").arg(model))
    }
    Quickshell.execDetached(args)
  }

  function refresh() {
    if (!reader.running) reader.running = true
  }

  // Reads every Logitech HID++ battery and every generic HID battery, with
  // the relative-motion capabilities of the device's inputs so Model.js can
  // tell a mouse from a keyboard. Globs both: the numbers change across
  // reconnects.
  Process {
    id: reader
    command: ["sh", "-c",
      "for d in /sys/class/power_supply/hidpp_battery_* /sys/class/power_supply/hid-*-battery; do " +
      "[ -r \"$d/capacity\" ] || continue; " +
      "rel=; for c in \"$d\"/device/input/input*/capabilities/rel; do [ -r \"$c\" ] && rel=\"$rel$(cat \"$c\"),\"; done; " +
      "printf '%s\\t%s\\t%s\\t%s\\t%s\\n' \"${d##*/}\" \"$rel\" \"$(cat \"$d/capacity\" 2>/dev/null)\" \"$(cat \"$d/status\" 2>/dev/null)\" \"$(cat \"$d/model_name\" 2>/dev/null)\"; " +
      "done; true"]
    stdout: StdioCollector { id: readerOut; waitForEnd: true }
    onExited: root.handleOutput(readerOut.text)
  }

  Timer {
    interval: root.pollSeconds * 1000
    running: root.live
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    // Icon only: the colour tells the charge, the tooltip and card the number.
    text: root.connected ? (root.charging ? "\u{F037D}\u{F140B}" : "\u{F037D}") : ""
    foreground: root.lightColor
    tooltipText: !root.connected || root.popupOpen ? ""
      : (root.charging ? strings.t("tooltip.charging") : strings.t("tooltip"))
          .arg(root.reading.model).arg(Commons.I18n.formatNumber(root.reading.capacity))
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) root.refresh()
      else root.popupOpen = !root.popupOpen
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen && root.connected
    contentWidth: popup.fittedContentWidth(Style.space(240))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Column {
      id: column
      width: parent.width
      spacing: Style.space(6)

      Text {
        textFormat: Text.PlainText
        text: root.connected ? root.reading.model : strings.t("popup.title")
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.subtitle
        font.bold: true
        elide: Text.ElideRight
        width: parent.width
      }
      Repeater {
        model: root.connected ? [
          { label: strings.t("popup.charge"), value: strings.t("label").arg(Commons.I18n.formatNumber(root.reading.capacity)),
            color: root.lightColor },
          { label: strings.t("popup.status"), value: root.statusText(root.reading.status), color: Commons.Color.popups.text },
          { label: strings.t("popup.source"), value: root.sourceText(root.reading.source), color: Commons.Color.popups.text },
          { label: strings.t("popup.updated"), value: root.checkedAt.toLocaleTimeString(Qt.locale(Commons.I18n.formatLocale), Locale.ShortFormat), color: Commons.Color.popups.text }
        ] : []
        delegate: Item {
          required property var modelData
          width: column.width
          implicitHeight: valueText.implicitHeight
          Text {
            textFormat: Text.PlainText
            text: modelData.label
            color: Commons.Color.popups.text
            opacity: 0.7
            font.family: Style.font.family
            font.pixelSize: Style.font.body
            anchors.left: parent.left
          }
          Text {
            id: valueText
            textFormat: Text.PlainText
            text: modelData.value
            color: modelData.color
            font.family: Style.font.family
            font.pixelSize: Style.font.body
            anchors.right: parent.right
          }
        }
      }
    }
  }
}
