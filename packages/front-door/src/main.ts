/** `front-door [settings file] [log file]`. Both have sensible defaults. */
import { appendFileSync, renameSync, statSync } from "node:fs";
import { loadConfig, SetupError } from "./config.js";
import { HubClient } from "./hub.js";
import { listeners } from "./listeners.js";
import { amazonVerify } from "./verify.js";

const MAX_LOG_BYTES = 1_000_000;

/** A task started by Windows has no window to print to, so it can use a file. */
function logger(file: string | undefined): (line: string) => void {
  return (line) => {
    const text = `${new Date().toISOString()} ${line}`;
    if (!file) return console.log(text);
    try {
      if (
        (statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_LOG_BYTES
      )
        renameSync(file, `${file}.old`);
      appendFileSync(file, `${text}\n`);
    } catch {
      // A full disk or a locked log shouldn't stop it answering.
    }
  };
}

const [configFile, logFile] = process.argv.slice(2);
const log = logger(logFile);
try {
  const config = loadConfig(configFile);
  const hub = new HubClient(config.hub, config.key);
  const open = listeners(config, hub, amazonVerify(), log);
  for (const { name, app, port } of open) {
    try {
      // Only this machine. A tunnel you choose brings their requests here.
      const address = await app.listen({ host: "127.0.0.1", port });
      log(`listening on ${address} for ${name}`);
    } catch (e) {
      // It quits so that whatever started it can try again. An assistant's port
      // being taken isn't worth losing Alexa for.
      if (name === "Alexa") throw e;
      process.exitCode = 1;
      log(`couldn't listen for ${name}: ${(e as Error).message}`);
    }
  }
  if (config.skillId !== null && !config.account)
    log("no account is set, so everyone is refused for Alexa");
  if (!config.mcp.key)
    log("no mcp_key is set, so everyone is refused for Claude Duet");
  else if (!config.mcp.host)
    log("no mcp_host is set, so Claude Duet can't reach it from outside");
  const stop = () => {
    for (const { app } of open) void app.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
} catch (e) {
  log(`couldn't start: ${(e as Error).message}`);
  if (!(e instanceof SetupError)) throw e;
  process.exitCode = 1;
}
