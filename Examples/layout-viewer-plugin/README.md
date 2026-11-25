# Layout Viewer

Layout Viewer is a StreamDock SDK example for displaying the row and column of a key, information slot, or knob. Coordinates start at zero. The title updates when the action appears.

Drag **Key Position** onto a supported slot. In its Property Inspector, choose **Mapped coordinates** (the default) or **Raw device coordinates**. Changing the option in one inspector updates all visible instances and saves the selection for other pages and future sessions.

The backend handles action lifecycle events and global settings in `plugin/index.js`. Device coordinate maps are in `plugin/keymap.json`. The Property Inspector is in `propertyInspector/`.

## Develop

From this example directory, run:

```sh
cd com.local.streamdock.layoutviewer.sdPlugin/plugin
npm install
npm run dev
```

Restart StreamDock after the first development install. Use **Layout Viewer → Key Position** to try the example.

## Package

In the same directory, run `npm run build`. The build installs the production plugin locally and writes the distributable `.sdPlugin` file to the plugin directory's `release/` folder.
