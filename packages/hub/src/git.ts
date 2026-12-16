import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
/** Commits are Apollo's, not yours: the history should say who did it. */
const AS_APOLLO = [
  "-c",
  "user.name=Apollo",
  "-c",
  "user.email=apollo@localhost",
];

/** Starts a repository in a folder Apollo has just made. */
export function startRepo(folder: string, message: string): Promise<boolean> {
  return quietly(async () => {
    await git(folder, "init", "--quiet", "--initial-branch=main");
    await git(folder, "add", "--all");
    await git(folder, ...AS_APOLLO, "commit", "--quiet", "-m", message);
  });
}

/** Commits one file and nothing else, so your unfinished edits stay yours. */
export function commitFile(
  folder: string,
  file: string,
  message: string,
): Promise<boolean> {
  return quietly(async () => {
    await git(
      folder,
      ...AS_APOLLO,
      "commit",
      "--quiet",
      "-m",
      message,
      "--",
      file,
    );
  });
}

function git(folder: string, ...args: string[]): Promise<unknown> {
  return run("git", ["-C", folder, ...args], { windowsHide: true });
}

/** Git is a bonus. Without it the files still work, they just have no history. */
async function quietly(work: () => Promise<void>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch {
    return false;
  }
}
