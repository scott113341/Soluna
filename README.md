# Soluna

This is a [Scriptable](https://scriptable.app) script that makes a widget with
various info about the sun, moon, and day length. I made it because all similar
apps I tried were ad-filled, require you to sign up for a premium subscription,
or just weren't customizable enough to show the exact info I want to see.

<img src="screenshot.jpeg" alt="A screenshot of the widget" width="350" />

The widget shows:

- The current day length, and the difference from yesterday
- The current sunrise/sunset times, and the differences from yesterday
- The yearly min and max day lengths, and the "percent of the way" between
  them. For example, if the shortest day of the year is 8hr, the longest day is
  16hr, and the day length is currently 9hr, it'll read 12.5%
- The current moon phase, illumination, and moonrise/moonset times
- The time and location of the last refresh

### Installation

You don't need to build anything. The ready-to-use script is
[`dist/Soluna.mjs`](dist/Soluna.mjs).

1. Install [Scriptable](https://scriptable.app) on your iPhone or iPad
2. Add the script to Scriptable, by either:
   - Creating a new script in the app and copy-pasting in the contents of
     [`dist/Soluna.mjs`](dist/Soluna.mjs)
   - Copying `dist/Soluna.mjs` to the Scriptable folder via iCloud Drive
3. Run the script once in Scriptable and allow location access. You should see a
   preview of the widget.
4. Add a medium-sized Scriptable widget to your Home Screen
5. Touch and hold the widget, tap "Edit Widget", and choose Soluna for display

To update, simply replace the script with the latest `dist/Soluna.mjs`.

### Development

1. Clone this repo
2. `npm install` dependencies
3. Copy `.example.env` to `.env`
4. Optional: if you want to sync the build to your device's Scriptable storage
   via iCloud Drive after each compilation change the `ICLOUD_SCRIPTABLE_PATH`
   env var `.env` to the correct value.
5. Optional: if you want to send `log` statements to an HTTP server instead of
   having to access them on-device, change the `LOG_URL` env var in `.env` to
   your desired endpoint. A simple server that just prints everything POSTed
   to it is included and can be started with `node log-server.mjs`.
6. Run `npm run dev`, which will watch for changes to `main.ts` and build to
   `dist/Soluna (Dev).mjs`
7. Run `npm run build` to write a production build to `dist/Soluna.mjs`
