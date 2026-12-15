import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

BarWidget {
  id: root
  moduleName: "herremig.mouse-battery"

  // ---- Settings: change these to taste ------------------------------------
  readonly property int lowThreshold: 20        // warning colour + notification below this %
  readonly property int criticalThreshold: 10   // critical colour + critical notification below this %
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
  readonly property string chargeLevel: connected ? Model.level(reading.capacity, lowThreshold, criticalThreshold) : "ok"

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

  function handleOutput(text) {
    root.reading = Model.parse(text)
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

  // Globs every hidpp_battery_*: the number changes across reconnects.
  Process {
    id: reader
    command: ["sh", "-c",
      "for d in /sys/class/power_supply/hidpp_battery_*; do " +
      "[ -r \"$d/capacity\" ] || continue; " +
      "printf '%s\\t%s\\t%s\\n' \"$(cat \"$d/capacity\" 2>/dev/null)\" \"$(cat \"$d/status\" 2>/dev/null)\" \"$(cat \"$d/model_name\" 2>/dev/null)\"; " +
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
    text: root.connected
      ? (root.charging ? "\u{F037D}\u{F140B}" : "\u{F037D}") + " " + strings.t("label").arg(Commons.I18n.formatNumber(root.reading.capacity))
      : ""
    foreground: root.chargeLevel === "critical" ? Commons.Color.urgent
      : root.chargeLevel === "low" ? Commons.Color.warning
      : (root.bar ? root.bar.barForeground : Commons.Color.foreground)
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
            color: root.chargeLevel === "critical" ? Commons.Color.urgent : root.chargeLevel === "low" ? Commons.Color.warning : Commons.Color.popups.text },
          { label: strings.t("popup.status"), value: root.statusText(root.reading.status), color: Commons.Color.popups.text },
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
