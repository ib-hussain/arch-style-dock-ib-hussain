// Test the artifact a user actually downloads, including the checked-in runtime.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";

const zip = process.argv[2];
const manifest = JSON.parse(readFileSync("metadata.json", "utf8"));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(manifest["version-name"], version);
assert.equal(basename(zip), `${manifest.uuid}.v${version}.zip`);

const expected = [
  "extension.js", "prefs.js", "metadata.json", "stylesheet.css", "media/logo.png",
  "LICENSE", "LICENSE.MacOSDock", `schemas/${manifest["settings-schema"]}.gschema.xml`,
  ...readdirSync("src/lib").filter(name => name.endsWith(".ts")).map(name => `lib/${name.slice(0, -3)}.js`),
];
const files = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trimEnd().split("\n");
assert.deepEqual(files.sort(), expected.sort(), "unexpected or missing files in the release ZIP");
for (const file of expected) {
  const data = execFileSync("unzip", ["-p", zip, file]);
  assert.ok(data.equals(readFileSync(file)), `${file} differs from the checkout. Run make sync-runtime after editing TypeScript.`);
}
console.log(`Checked ${files.length} files in ${zip}`);
