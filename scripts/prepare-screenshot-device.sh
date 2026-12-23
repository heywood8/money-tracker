#!/usr/bin/env bash
# Puts an emulator into the one state every screenshot run starts from, so that two
# runs of the same code give the same pictures and a difference means the app changed.
#
# What it pins, and why:
#   - no network: exchange rates move the converted totals, and a newer release puts
#     the "Update available" prompt over the app. Offline the app uses its own rates.
#   - the date: the demo operations are booked on "today", so the month name, the
#     charts and the forecast all follow the calendar.
#   - the status bar: clock, battery, signal and other apps' icons.
#
# Only for a throwaway emulator: it needs `adb root` and leaves the device offline and
# on the wrong date until it is booted again. Run it before the app's first launch.
#
# Run: bash scripts/prepare-screenshot-device.sh [serial]

set -euo pipefail

SERIAL="${1:-}"
# mmddHHMMyyyy.ss, the format of Android's `date`. Mid-month, so that the charts have
# days on both sides and the forecast has something left to forecast.
FIXED_DATE="011512002026.00"

adb_() { if [ -n "$SERIAL" ]; then adb -s "$SERIAL" "$@"; else adb "$@"; fi; }

case "$(adb_ shell getprop ro.kernel.qemu | tr -d '\r')$(adb_ shell getprop ro.boot.qemu | tr -d '\r')" in
  *1*) ;;
  *) echo "Not an emulator, leaving it alone." >&2; exit 1 ;;
esac

adb_ root
adb_ wait-for-device

adb_ shell svc wifi disable
adb_ shell svc data disable

adb_ shell settings put global auto_time 0
adb_ shell settings put global auto_time_zone 0
adb_ shell cmd alarm set-timezone UTC
adb_ shell date "$FIXED_DATE"

adb_ shell settings put global sysui_demo_allowed 1
demo() { adb_ shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null; }
demo enter
demo clock -e hhmm 1200
demo battery -e level 100 -e plugged false
demo network -e wifi show -e level 4 -e mobile hide
demo notifications -e visible false

adb_ shell date
