# Deck Controls

A StreamDock plugin that puts Windows and [Micup](https://micup.gg) controls on your deck. Every key shows the **real** state, read from Windows or live from Micup, so it stays right when you change things from the app, a headset button or another device.

<p>
  <img src="docs/images/dnd-off.png" width="96" alt="Key image when Do Not Disturb is off">
  &nbsp;
  <img src="docs/images/dnd-on.png" width="96" alt="Key image when Do Not Disturb is on">
</p>

## Actions

| Action | What it does |
| --- | --- |
| **Do Not Disturb Toggle** | Turns Windows 11 Do Not Disturb on or off. Follows changes made in the Notification Center or the Settings app. |
| **Mute** | Mutes or unmutes your microphone on Micup. |
| **Deafen** | Deafens or undeafens your Micup audio. |
| **Status** | Sets your Micup status: online, idle, do not disturb or invisible. |
| **Voice Channel** | Joins a Micup voice channel you pick. Pressing it while already in that channel leaves the call. |
| **Camera** | Turns your Micup camera on or off. |
| **Micup Volume** | Sets, steps or mutes Micup's volume in the Windows mixer, leaving system volume alone. |
| **Performance mode** | Turns Micup's performance mode on or off. |

Keys can show live information in their title: type a placeholder such as `{state}` or `{volume}` into the key's **Title** field.

- No administrator rights and no data collection. The only network traffic is to the Micup instance you configure.

## Compatibility

| | Status |
| --- | --- |
| Windows 11 | Supported (tested on 25H2, build 26200) |
| Fifine AmpliGame with Fifine Control Deck 3.10 | Tested on the AmpliGame D6 |
| Other StreamDock-based apps (Node.js 20 runtime) | Expected to work |
| Elgato Stream Deck 7.1+ | Supported |
| macOS | Not supported (the actions use Windows-only APIs) |

## Install

**Ready-made package:** download `com.mcristoni.windows-shortcuts.sdPlugin` from the [latest release](https://github.com/MCristoni/windows-shortcuts-streamdeck/releases/latest) and open it in the app. The actions appear in the **Deck Controls** category.

The package is a zip archive with a single top-level folder named after it, so it can also be installed by hand: rename it to `com.mcristoni.windows-shortcuts.sdPlugin.zip`, close the app, extract it into `%APPDATA%\HotSpot\StreamDock\plugins\` and start the app again.

**From source** (Windows, Node.js 20 or newer):

```bash
npm install
npm run build
```

The plugin is built into `com.mcristoni.windows-shortcuts.sdPlugin/bin/plugin.js`. Copy the `com.mcristoni.windows-shortcuts.sdPlugin` folder into the StreamDock plugins folder, or run `npm run pack` to write both installers to `dist/`:

| File | For |
| --- | --- |
| `com.mcristoni.windows-shortcuts.sdPlugin` | StreamDock-based apps (Fifine Control Deck, Mirabox StreamDock) |
| `com.mcristoni.windows-shortcuts.streamDeckPlugin` | Elgato Stream Deck |

The StreamDock package is written by `tools/make-installer.mjs`, which reads the archive back after writing it and fails the build unless it has exactly one top-level folder named `com.mcristoni.windows-shortcuts.sdPlugin`, forward-slash entry names and a `manifest.json`.

## Setting up the Micup actions

The Windows action works out of the box. The Micup ones need two one-time steps.

1. **Turn on Micup's global shortcuts.** Several keys act by pressing Micup's own shortcut, which by default only fires while Micup's window is focused. In Micup, open **Settings → Keyboard shortcuts** and turn on **Global keybind** in the row menu of each shortcut you want to use. Each key's settings show which shortcut it sends and let you change it.
2. **Connect your account.** Press **Connect** in a key's settings. A browser tab opens with a code to approve. The sign-in happens in your own browser through Micup's browser sign-in flow; the plugin never sees your password, only the session token Micup returns, which it keeps in the host app's global settings.

Connecting is optional: the keys still act without it, but they cannot read the real state.

## How it works

The plugin is written in TypeScript with the `@elgato/streamdeck` SDK (v2), which StreamDock-based apps also run. The manifest targets `"Nodejs": { "Version": "20" }`, the runtime bundled with StreamDock-based apps.

**Windows** is reached through long-lived PowerShell workers driving COM interfaces: `QuietHoursSettings` for Do Not Disturb, and the audio session APIs for Micup's mixer volume. The Do Not Disturb and keystroke scripts are embedded in the compiled plugin and passed via `-EncodedCommand`, so nothing is read from disk at runtime. The audio script is too large for a command line, so it is written to a fresh temporary directory, run from there, and deleted when the plugin exits.

**Micup** exposes no local RPC, and its voice state belongs to whichever gateway session owns it, so no API call can mute the running client. The actions therefore split acting from reading: they press Micup's own global shortcut through `SendInput`, or use its REST API where one exists, and read the live state from its gateway WebSocket. That is what keeps a key correct when you mute from the app itself.

## More information

This folder is a copy of the plugin source. Full documentation, issues and releases live in the main repository: <https://github.com/MCristoni/windows-shortcuts-streamdeck>.

## License

[MIT](LICENSE) © Matheus Cristoni. The plugin and category icons are based on [Lucide](https://lucide.dev) (ISC) and the Micup action icons on [Phosphor Icons](https://phosphoricons.com) (MIT); see [Third-party notices](THIRD_PARTY_NOTICES.md).

Not affiliated with or endorsed by Microsoft, Micup, Elgato (Corsair), Mirabox or Fifine.
