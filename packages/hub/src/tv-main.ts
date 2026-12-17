import { readFileSync } from "node:fs";
import { isIPv4 } from "node:net";
import { join } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";
import { apolloHome } from "./config.js";
import { buildTvServer } from "./tv.js";

const ip = z.string().refine((value) => isIPv4(value) && value !== "0.0.0.0");
const schema = z.strictObject({
  host: ip,
  roku: ip,
  port: z.number().int().min(1).max(65535).default(8770),
  key: z.string().regex(/^apollo_tv_[\w-]{43}$/),
});

const home = apolloHome();
const settings = join(home, "tv.toml");
try {
  const config = schema.parse(parse(readFileSync(settings, "utf8")));
  const app = buildTvServer(join(home, "apollo.db"), config.roku, config.key);
  try {
    const url = await app.listen({ host: config.host, port: config.port });
    console.log(`Apollo TV feed is ready at ${url}/dashboard.`);
    await new Promise<void>((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  } finally {
    await app.close();
  }
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;
  console.error(
    code
      ? `Apollo TV feed failed to start (${code}). Check ${settings}.`
      : `Check the host, roku, port and key in ${settings}.`,
  );
  process.exitCode = 1;
}
