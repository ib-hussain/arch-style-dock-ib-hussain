// Reads a recording made from production-mockup.html (tests/reference/record.cjs): JSON, plain or gzipped.
// The recordings that ship in tests/fixtures are gzipped; a fresh one from the recorder is plain.

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export function readRecording(file) {
  const bytes = readFileSync(file);
  return JSON.parse((file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"));
}
