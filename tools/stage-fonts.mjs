// The HTML examples use WOFF. Pango's Fontconfig backend can silently skip
// that wrapper, so unpack the same TrueType tables at build time (WOFF 1.0).
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

function checksum(table) {
  let sum = 0;
  for (let i = 0; i < table.length; i += 4) sum = (sum + table.readUInt32BE(i)) >>> 0;
  return sum;
}

function unpack(woff, weight) {
  assert.equal(woff.toString("ascii", 0, 4), "wOFF");
  assert.equal(woff.readUInt32BE(4), 0x10000, "expected TrueType outlines");
  assert.equal(woff.readUInt32BE(8), woff.length);
  const count = woff.readUInt16BE(12);
  const size = woff.readUInt32BE(16);
  assert.ok(count > 0 && size < 4 * 1024 * 1024, "unexpected dock font size");
  const font = Buffer.alloc(size);
  const power = Math.floor(Math.log2(count));
  font.writeUInt32BE(0x10000);
  font.writeUInt16BE(count, 4);
  font.writeUInt16BE(16 << power, 6);
  font.writeUInt16BE(power, 8);
  font.writeUInt16BE(16 * count - (16 << power), 10);

  let offset = 12 + 16 * count;
  const tables = new Map();
  for (let i = 0; i < count; i++) {
    const entry = 44 + i * 20;
    const tag = woff.toString("ascii", entry, entry + 4);
    const start = woff.readUInt32BE(entry + 4);
    const stored = woff.readUInt32BE(entry + 8);
    const length = woff.readUInt32BE(entry + 12);
    const sum = woff.readUInt32BE(entry + 16);
    assert.ok(stored <= length && offset + length <= size && start + stored <= woff.length);
    const data = woff.subarray(start, start + stored);
    const raw = stored === length ? data : inflateSync(data, { maxOutputLength: length });
    assert.equal(raw.length, length, tag);
    const record = 12 + 16 * i;
    font.write(tag, record, 4, "ascii");
    font.writeUInt32BE(sum, record + 4);
    font.writeUInt32BE(offset, record + 8);
    font.writeUInt32BE(length, record + 12);
    raw.copy(font, offset);
    tables.set(tag, offset);
    // The table checksum treats checkSumAdjustment as zero. The completed
    // file gets its own adjustment because its table offsets can change.
    if (tag === "head") font.writeUInt32BE(0, offset + 8);
    const end = (offset + length + 3) & ~3;
    assert.equal(checksum(font.subarray(offset, end)), sum, tag);
    offset = end;
  }
  assert.equal(offset, size);
  assert.equal(font.readUInt16BE(tables.get("OS/2") + 4), weight, "wrong font weight");
  font.writeUInt32BE((0xb1b0afba - checksum(font)) >>> 0, tables.get("head") + 8);
  return font;
}

const [source, target] = process.argv.slice(2);
mkdirSync(target, { recursive: true });
for (const [suffix, weight] of [[2, 400], [1, 700]]) {
  const woff = readFileSync(join(source, `myCustom_SF_looking_linux_font.${suffix}.woff`));
  writeFileSync(join(target, `dock-${weight}.ttf`), unpack(woff, weight));
}
copyFileSync(join(source, "LICENSE"), join(target, "LICENSE"));
