// Builds the plugin and writes the release artifacts to dist/ (npm run pack):
//   com.mcristoni.windows-shortcuts.streamDeckPlugin -> Elgato Stream Deck (double-click to install)
//   com.mcristoni.windows-shortcuts.sdPlugin         -> StreamDock / Fifine Control Deck (open it in the app)
// Both are zip archives whose single root is the .sdPlugin folder; they differ only in the extension
// each app looks for, and StreamDock wants the archive named exactly like that root folder.
import { execSync } from "node:child_process";
import { rmSync } from "node:fs";

const UUID = "com.mcristoni.windows-shortcuts";
const OUT_DIR = "dist";

const run = (command) => execSync(command, { stdio: "inherit" });

rmSync(OUT_DIR, { recursive: true, force: true });
run("npm run build");
run(`npx streamdeck pack ${UUID}.sdPlugin --output ${OUT_DIR} --force --no-update-check`);
run(`node tools/make-installer.mjs ${UUID} ${OUT_DIR}`);

console.log(`\nRelease artifacts:\n  ${OUT_DIR}/${UUID}.streamDeckPlugin  (Elgato Stream Deck)\n  ${OUT_DIR}/${UUID}.sdPlugin          (StreamDock / Fifine Control Deck)`);
