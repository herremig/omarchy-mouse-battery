# Mouse Battery

**Your wireless mouse's charge in the Omarchy bar.** A mouse icon
coloured like a traffic light, with a warning before it runs flat.

![Mouse Battery: the mouse icon in amber with a charging bolt](preview.png)

Many Logitech mice on a USB receiver (Lightspeed, Unifying or Bolt) never
show up in `upower`, so battery widgets built on it can't see them. The
kernel's `hid-logitech-hidpp` driver still reports their charge in
`/sys/class/power_supply/hidpp_battery_*`, and Mouse Battery reads it from
there. Built and tested with a G305 X SUPERLIGHT.

## Which mice work

It looks in three places, in this order, and shows the first mouse it finds:

| Source | Covers |
| --- | --- |
| Logitech HID++ (`hidpp_battery_*`) | most Logitech wireless mice, on a receiver and some over Bluetooth |
| HID battery (`hid-*-battery`) | mice whose HID reports include a battery level, often over Bluetooth |
| UPower | Bluetooth mice that report their battery through BlueZ |

Click the widget to see which source a reading came from.

Only mice count. A device counts as a mouse only if its input reports
relative X/Y motion. A Logitech keyboard on the same receiver, a stylus or a
touchpad also has a battery but doesn't move that way, so it is never shown
in the mouse's place.

What won't work: gaming mice that report their battery only through the
vendor's own protocol (most Razer, Corsair and SteelSeries mice; Razer
needs OpenRazer), and cheap 2.4 GHz mice that never send a battery level.
To check a mouse, look for it in `ls /sys/class/power_supply/` or
`upower -e`.

## What it shows

### In the bar

A mouse icon whose colour shows the charge, using your theme's green, yellow
and red. A lightning bolt appears beside it while the mouse charges, in
whichever colour fits the charge.

![The mouse icon in green (50–100%), amber (20–49%) and red (below 20%), and amber with a lightning bolt while charging](docs/colours.png)

| Colour | Charge | Meaning |
| --- | --- | --- |
| green | 50–100% | plenty left |
| amber | 20–49% | charge it when convenient |
| red | below 20% | charge it soon; the low alert has fired |

Hover for the exact percentage. If the receiver is unplugged or the mouse is
off, the widget hides itself.

### On click

Click the icon for a card with the model, the charge (in the same colour as
the icon), the status, which [source](#which-mice-work) the reading came
from, and the time of the last check. Click anywhere else to close it.
Right-click the icon to check right away.

![The card under the icon: G305 X SUPERLIGHT, charge 45%, status Charging, source Logitech HID++, checked 11:30 AM](docs/popup.png)

The colours follow your theme, so they will look different from these with
another theme.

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

Needs a mouse from [Which mice work](#which-mice-work). Optional: `node` to run the
tests.

## Uninstall

```bash
omarchy plugin remove herremig.mouse-battery
```

It leaves nothing behind: it writes no files.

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
`status` and `model_name` from every `hidpp_battery_*` and `hid-*-battery`
device, together with the `capabilities/rel` of each device's inputs. The
numbers can change after a reconnect, so they're never hard-coded. It then
adds UPower's devices of type Mouse, skipping any it already read from
sysfs. The rules for picking the mouse, parsing, traffic-light colours and
alerts are in [`Model.js`](Model.js). The model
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
