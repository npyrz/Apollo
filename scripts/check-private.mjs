/**
 * Fails if a file in this public repo holds a key or someone's home setup.
 *
 *   npm run check:private      (after a build)
 *
 * It reads every file Git tracks or would add. To catch names only you would
 * recognise, list them one per line in ~/.apollo/private-words.txt. That file
 * stays on your machine, so CI can't check those words: run this yourself
 * before you push.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findPrivate } from "../packages/shared/dist/index.js";

const home = process.env.APOLLO_HOME ?? join(homedir(), ".apollo");
const wordsFile = join(home, "private-words.txt");
const words = existsSync(wordsFile)
  ? readFileSync(wordsFile, "utf8").split(/\r?\n/)
  : [];

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((f) => f && existsSync(f));

let found = 0;
for (const file of files) {
  const bytes = readFileSync(file);
  if (bytes.includes(0)) continue; // binary
  for (const { line, kind } of findPrivate(bytes.toString("utf8"), words)) {
    console.error(`${file}:${line}  ${kind}`);
    found++;
  }
}

if (found > 0) {
  console.error(`\n${found} private detail(s) found. Remove them first.`);
  process.exit(1);
}
console.log(`Checked ${files.length} files. No private details found.`);
