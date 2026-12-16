// Test the artifact a user actually downloads, including the checked-in runtime.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { inflateSync } from "node:zlib";

const zip = process.argv[2];
const manifest = JSON.parse(readFileSync("metadata.json", "utf8"));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(manifest["version-name"], version);
assert.equal(basename(zip), `${manifest.uuid}.v${version}.zip`);

// Compare the ZIP with the original WOFFs, even from a checkout without dist/.
// The sfnt checksum adjustment is the only field allowed to change.
function checkFont(data, source) {
  const woff = readFileSync(source);
  assert.equal(data.readUInt32BE(0), 0x10000, "TrueType header");
  const count = woff.readUInt16BE(12);
  assert.equal(data.readUInt16BE(4), count);
  assert.equal(data.length, woff.readUInt32BE(16));
  let checksum = 0;
  for (let i = 0; i < data.length; i += 4) checksum = (checksum + data.readUInt32BE(i)) >>> 0;
  assert.equal(checksum, 0xb1b0afba, `invalid TrueType checksum for ${source}`);
  for (let i = 0; i < count; i++) {
    const from = 44 + 20 * i;
    const to = 12 + 16 * i;
    const tag = woff.toString("ascii", from, from + 4);
    assert.equal(data.toString("ascii", to, to + 4), tag);
    const offset = woff.readUInt32BE(from + 4);
    const size = woff.readUInt32BE(from + 8);
    const length = woff.readUInt32BE(from + 12);
    const compressed = woff.subarray(offset, offset + size);
    const raw = size === length ? compressed : inflateSync(compressed);
    assert.equal(data.readUInt32BE(to + 12), length, tag);
    const start = data.readUInt32BE(to + 8);
    const table = data.subarray(start, start + length);
    if (tag === "head") table.copy(raw, 8, 8, 12);
    assert.ok(table.equals(raw), `${tag} changed in ${source}`);
  }
}

const fonts = new Map([
  ["assets/dock-400.ttf", "assets/myCustom_SF_looking_linux_font.2.woff"],
  ["assets/dock-700.ttf", "assets/myCustom_SF_looking_linux_font.1.woff"],
]);
const expected = [
  ...fonts.keys(), "assets/LICENSE",
  "extension.js", "prefs.js", "metadata.json", "stylesheet.css", "media/logo.png",
  "LICENSE", "LICENSE.MacOSDock", `schemas/${manifest["settings-schema"]}.gschema.xml`,
  ...readdirSync("src/lib").filter(name => name.endsWith(".ts")).map(name => `lib/${name.slice(0, -3)}.js`),
];
const files = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trimEnd().split("\n");
assert.deepEqual(files.sort(), expected.sort(), "unexpected or missing files in the release ZIP");
for (const file of expected) {
  const data = execFileSync("unzip", ["-p", zip, file]);
  if (fonts.has(file)) {
    checkFont(data, fonts.get(file));
    continue;
  }
  assert.ok(data.equals(readFileSync(file)), `${file} differs from the checkout. Run make sync-runtime after editing TypeScript.`);
}
console.log(`Checked ${files.length} files in ${zip}`);
