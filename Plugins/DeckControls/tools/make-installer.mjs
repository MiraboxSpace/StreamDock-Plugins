/**
 * Builds the StreamDock installer, which users open directly in the app.
 *
 * The format is a plain ZIP whose single top-level folder is the .sdPlugin directory, and whose
 * filename is that same folder name with no .zip suffix. The two must match exactly.
 *
 * The archive is written here rather than with PowerShell's Compress-Archive, which stores
 * entry names with backslashes; the ZIP format uses forward slashes and a reader is free to
 * reject the rest. Everything is checked before the file is handed over.
 *
 *   node tools/make-installer.mjs <uuid> [outputDir]
 */

import { deflateRawSync } from "node:zlib";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const uuid = process.argv[2];
const outputDir = process.argv[3] ?? "dist";
if (!uuid) throw new Error("usage: node tools/make-installer.mjs <uuid> [outputDir]");

const folder = `${uuid}.sdPlugin`;
if (!existsSync(path.join(folder, "bin", "plugin.js"))) throw new Error("bin/plugin.js is missing — build first");

/** Everything the plugin reads at runtime, and nothing else: no sources, logs or node_modules. */
const RUNTIME_ENTRIES = ["manifest.json", "bin", "imgs", "ui"];

function collect(relative) {
	const absolute = path.join(folder, relative);
	if (!existsSync(absolute)) return [];
	if (statSync(absolute).isFile()) return [relative];
	return readdirSync(absolute).flatMap((child) => collect(path.join(relative, child)));
}

const files = RUNTIME_ENTRIES.flatMap((entry) => collect(entry)).sort();
if (files.length === 0) throw new Error("nothing to package");

// --- minimal ZIP writer (deflate, no data descriptors) -------------------------------------
const CRC_TABLE = Array.from({ length: 256 }, (_, i) => {
	let c = i;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(buffer) {
	let c = 0xffffffff;
	for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

const locals = [];
const central = [];
let offset = 0;

for (const file of files) {
	// The ZIP format uses forward slashes, whatever the host platform uses.
	const name = Buffer.from(`${folder}/${file.split(path.sep).join("/")}`, "utf8");
	const contents = readFileSync(path.join(folder, file));
	const deflated = deflateRawSync(contents, { level: 9 });
	const crc = crc32(contents);

	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(20, 4); // version needed
	local.writeUInt16LE(0x0800, 6); // UTF-8 names
	local.writeUInt16LE(8, 8); // deflate
	local.writeUInt32LE(crc, 14);
	local.writeUInt32LE(deflated.length, 18);
	local.writeUInt32LE(contents.length, 22);
	local.writeUInt16LE(name.length, 26);
	locals.push(local, name, deflated);

	const entry = Buffer.alloc(46);
	entry.writeUInt32LE(0x02014b50, 0);
	entry.writeUInt16LE(20, 4); // version made by
	entry.writeUInt16LE(20, 6); // version needed
	entry.writeUInt16LE(0x0800, 8);
	entry.writeUInt16LE(8, 10);
	entry.writeUInt32LE(crc, 16);
	entry.writeUInt32LE(deflated.length, 20);
	entry.writeUInt32LE(contents.length, 24);
	entry.writeUInt16LE(name.length, 28);
	entry.writeUInt32LE(offset, 42);
	central.push(entry, name);

	offset += local.length + name.length + deflated.length;
}

const centralBuffer = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuffer.length, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(outputDir, { recursive: true });
const installer = path.join(outputDir, folder);
writeFileSync(installer, Buffer.concat([...locals, centralBuffer, end]));

// --- read the written file back and check it against the format the host expects -----------
const written = readFileSync(installer);
const eocd = written.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
if (eocd < 0) throw new Error("the archive has no end-of-central-directory record");

const entryCount = written.readUInt16LE(eocd + 10);
const names = [];
let cursor = written.readUInt32LE(eocd + 16);
for (let i = 0; i < entryCount; i++) {
	if (written.readUInt32LE(cursor) !== 0x02014b50) throw new Error(`central directory entry ${i} is malformed`);
	const nameLength = written.readUInt16LE(cursor + 28);
	names.push(written.toString("utf8", cursor + 46, cursor + 46 + nameLength));
	cursor +=
		46 + nameLength + written.readUInt16LE(cursor + 30) + written.readUInt16LE(cursor + 32);
}

if (entryCount !== files.length) throw new Error(`the archive lists ${entryCount} entries, expected ${files.length}`);

const backslashed = names.filter((name) => name.includes("\\"));
if (backslashed.length > 0) throw new Error(`entry names must use forward slashes: ${backslashed.join(", ")}`);

const roots = [...new Set(names.map((name) => name.split("/")[0]))];
if (roots.length !== 1 || roots[0] !== folder) {
	throw new Error(`the archive must hold exactly one top-level folder named ${folder}, found: ${roots.join(", ")}`);
}
if (!names.includes(`${folder}/manifest.json`)) throw new Error("manifest.json is missing from the archive");

console.log(`StreamDock installer: ${installer} (${(written.length / 1024).toFixed(1)} KB)`);
console.log(`checked: ${entryCount} entries, one top-level folder "${folder}", forward slashes, manifest present`);
for (const name of names) console.log(`  ${name}`);
