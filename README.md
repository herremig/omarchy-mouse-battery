# Mouse Battery

**Your wireless Logitech mouse's charge in the Omarchy bar.** A mouse icon
coloured like a traffic light, with a warning before it runs flat.

![Mouse Battery: the mouse icon in amber with a charging bolt](preview.png)

Many Logitech mice on a USB receiver (Lightspeed or Unifying) never show up
in `upower`, so battery widgets built on it can't see them. The kernel's
`hid-logitech-hidpp` driver still reports their charge in
`/sys/class/power_supply/hidpp_battery_*`, and Mouse Battery reads it from
there. Built and tested with a G305 X SUPERLIGHT.

## What it shows

- **Bar:** a mouse icon, with a lightning bolt while the mouse charges. Its
  colour shows the charge, using your theme's green, yellow and red:

  | Colour | Charge | Meaning |
  | --- | --- | --- |
  | green | 50–100% | plenty left |
  | amber | 20–49% | charge it when convenient |
  | red | below 20% | charge it soon; the low alert has fired |

  Hover for the exact percentage.
- **No mouse:** if the receiver is unplugged or the mouse is off, the widget
  hides itself.
- **Click** for a card with the model, charge, status and the time of the
  last check. **Right-click** to check right away.

## Notifications

- One notification when the charge drops below 20%, and one critical
  notification below 10%.
- Each is sent once per drop. It is sent again only after the mouse has
  charged back to 2% above the threshold, so a reading that wobbles around
  20% doesn't repeat it.
- One notification when charging finishes (status goes from Charging to Full).

The alerts depend on the charge alone. The driver's `online` flag and, on
some mice, its `status` aren't reliable, so `online` is ignored and `status`
only drives the charging bolt and the "fully charged" notification.

## Install

```bash
omarchy plugin add https://github.com/herremig/omarchy-mouse-battery.git --enable
omarchy bar put herremig.mouse-battery --section right
```

Needs a mouse that the `hid-logitech-hidpp` driver handles. Check with
`ls /sys/class/power_supply/hidpp_battery_*`. Optional: `node` to run the
tests.

## Settings

At the top of [`BarWidget.qml`](BarWidget.qml):

| Setting | Default | |
| --- | --- | --- |
| `greenFrom` | 50 | icon is green at or above this % |
| `lowThreshold` | 20 | icon turns red and the low notification fires below this % |
| `criticalThreshold` | 10 | critical notification below this % |
| `rearmMargin` | 2 | how far back above a threshold before its alert can repeat |
| `notifyWhenFull` | true | notify once when charging finishes |
| `pollSeconds` | 60 | how often to read the charge |

## How it works

Once a minute the widget runs a fixed `sh` snippet that reads `capacity`,
`status` and `model_name` from every `hidpp_battery_*` device. The number
can change after a reconnect, so it's never hard-coded. The rules for
parsing, traffic-light colours and alerts are in [`Model.js`](Model.js). The model
name is trimmed and stripped of markup before it's shown or sent in a
notification. The colours are read from the current theme's
`colors.toml` and follow theme changes, falling back to the shell's own
accent, warning and urgent colours. Everything is drawn as plain text, notifications go to
`notify-send` as arguments (never through a shell), and the plugin makes
no network requests.

## Tests

```bash
tests/run.sh
```

## License

MIT
