// Renders the action PNGs for the Micup actions (npm run action-icons).
//
// It never writes the Do Not Disturb art in imgs/actions/dnd/, which is hand-edited; the guard
// below fails the run rather than letting a stray entry overwrite it. The plugin and category
// icons come from the user's own SVGs via tools/build-icons.mjs.
//
// The glyphs are the same ones Micup uses in its own voice bar: Phosphor Icons at the "fill"
// weight. Taking them from the @phosphor-icons/core package (MIT) keeps the artwork identical
// to the app without copying anything out of Micup, whose own code is AGPL.
//
// Each image is written at its base size and as @2x, the convention Stream Deck and StreamDock
// read. Sizes follow the Elgato guidelines: key 72, action list 20, category 28, plugin 256.
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SD_PLUGIN = "com.mcristoni.windows-shortcuts.sdPlugin";
const PHOSPHOR = "node_modules/@phosphor-icons/core/assets/fill";

const WHITE = "#ffffff";
/** Sampled from Micup's own voice bar. */
const MICUP_IDLE = "#9a9da7";
const MICUP_RED = "#ff6b6b";
const MICUP_PURPLE = "#bf94ff";
/** Micup turns the mic and speaker red while they are off; the keys echo that. */
const RED = MICUP_RED;
const DIM = "#6f7278";
const GREEN = "#43a25a";
/** Marks the communication role, so it reads apart from the ordinary default. */
const BLUE = "#5865f2";

const IMAGES = [
	{ glyph: "microphone-fill", output: "imgs/actions/mute/off", size: 72, colour: MICUP_IDLE },
	{ glyph: "microphone-slash-fill", output: "imgs/actions/mute/on", size: 72, colour: RED },
	{ glyph: "microphone-fill", output: "imgs/actions/mute/action", size: 20, colour: WHITE },

	{ glyph: "speaker-high-fill", output: "imgs/actions/deafen/off", size: 72, colour: MICUP_IDLE },
	{ glyph: "speaker-slash-fill", output: "imgs/actions/deafen/on", size: 72, colour: RED },
	{ glyph: "speaker-high-fill", output: "imgs/actions/deafen/action", size: 20, colour: WHITE },

	{ glyph: "circle-fill", output: "imgs/actions/status/action", size: 20, colour: WHITE },

	{ glyph: "speaker-simple-high-fill", output: "imgs/actions/voice-channel/away", size: 72, colour: WHITE },
	{ glyph: "speaker-simple-high-fill", output: "imgs/actions/voice-channel/here", size: 72, colour: GREEN },
	{ glyph: "speaker-simple-high-fill", output: "imgs/actions/voice-channel/action", size: 20, colour: WHITE },

	{ glyph: "video-camera-slash-fill", output: "imgs/actions/camera/off", size: 72, colour: MICUP_IDLE },
	{ glyph: "video-camera-fill", output: "imgs/actions/camera/on", size: 72, colour: GREEN },
	{ glyph: "video-camera-fill", output: "imgs/actions/camera/action", size: 20, colour: WHITE },

	{ glyph: "speaker-high-fill", output: "imgs/actions/volume/key", size: 72, colour: WHITE },
	{ glyph: "speaker-high-fill", output: "imgs/actions/volume/action", size: 20, colour: WHITE },

	{ glyph: "game-controller-fill", output: "imgs/actions/performance/off", size: 72, colour: MICUP_IDLE },
	{ glyph: "game-controller-fill", output: "imgs/actions/performance/on", size: 72, colour: MICUP_PURPLE },
	{ glyph: "game-controller-fill", output: "imgs/actions/performance/action", size: 20, colour: WHITE }
];

/** One pair per status: in colour while it is the current status, grey while it is not. */
const STATUSES = [
	{ name: "online", glyph: "circle-fill", colour: GREEN },
	{ name: "idle", glyph: "moon-fill", colour: "#ca9654" },
	{ name: "dnd", glyph: "minus-circle-fill", colour: RED },
	{ name: "invisible", glyph: "eye-slash-fill", colour: "#82838b" }
];

for (const { name, glyph, colour } of STATUSES) {
	IMAGES.push({ glyph, output: `imgs/actions/status/${name}-on`, size: 72, colour });
	IMAGES.push({ glyph, output: `imgs/actions/status/${name}-off`, size: 72, colour: DIM });
}

/** Keeps the glyph clear of the key edges. */
const PADDING = 0.16;

function render(glyph, colour, width) {
	const source = readFileSync(`${PHOSPHOR}/${glyph}.svg`, "utf8");
	const inner = source.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
	const inset = 256 * PADDING;
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="${colour}">` +
		`<g transform="translate(${inset} ${inset}) scale(${1 - PADDING * 2})">${inner}</g></svg>`;
	return new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
}

/** Hand-edited art this script must never touch. */
const PROTECTED = ["imgs/actions/dnd/", "imgs/plugin/"];

for (const { output } of IMAGES) {
	const clash = PROTECTED.find((prefix) => output.startsWith(prefix));
	if (clash) throw new Error(`refusing to write ${output}: ${clash} is edited by hand`);
}

for (const { glyph, output, size, colour } of IMAGES) {
	for (const [suffix, width] of [
		["", size],
		["@2x", size * 2]
	]) {
		const file = path.join(SD_PLUGIN, `${output}${suffix}.png`);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, render(glyph, colour, width));
		console.log(`${file} (${width}x${width})`);
	}
}
