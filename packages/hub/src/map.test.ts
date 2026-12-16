import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RouteMap } from "./map.js";
import { Wiki } from "./wiki.js";

let home: string;
let map: RouteMap;
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "apollo-map-"));
  await new Wiki(join(home, "wiki")).createIfMissing();
  map = new RouteMap(join(home, "wiki"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const file = () => join(home, "wiki", "routes.toml");
const read = () => readFileSync(file(), "utf8");
const write = (text: string) => writeFileSync(file(), text);
const AGENTS = `[agents.a]
name = "A"
provider = "p"
model = "m"

[agents.b]
name = "B"
link = "https://example.com"
`;

it("the starter Map reads, and every kind of work can start", async () => {
  const { work, problem } = await map.view();
  expect(problem).toBeNull();
  expect(work.map((w) => w.id)).toEqual(["build", "small", "review"]);
  for (const w of work)
    expect(await map.agentFor(w.id)).toHaveProperty("model");
});

describe("changing one line", () => {
  it("keeps every comment and everything else", async () => {
    const before = read();
    expect(await map.assign("review", "haiku-low")).toBe(
      "Claude Haiku, low effort",
    );
    expect((await map.agentFor("review")).model).toBe("claude-haiku-5-5");
    const changed = read()
      .split("\n")
      .filter((line, i) => line !== before.split("\n")[i]);
    expect(changed).toEqual(['agent = "haiku-low"']);
  });

  it("works whatever order the lines are in", async () => {
    write(`${AGENTS}
[[work]]
agent = 'a' # for now
name = "One"
id = "one"

[[work]]
id = "two"
name = "Two"
agent = "a"
`);
    await map.assign("one", "b");
    expect(read()).toContain('agent = "b" # for now');
    expect((await map.view()).work.map((w) => w.agent)).toEqual(["b", "a"]);
  });

  it("leaves a file it can't edit safely as it was", async () => {
    const text = `work = [{ id = "one", name = "One", agent = "a" }]\n${AGENTS}`;
    write(text);
    await expect(map.assign("one", "b")).rejects.toThrow(/by hand/);
    expect(read()).toBe(text);
  });
});

describe("explaining what's wrong", () => {
  const work = (agent: string) =>
    `${AGENTS}\n[[work]]\nid = "x"\nname = "X"\nagent = "${agent}"\n`;

  it.each([
    ["broken TOML", "[agents", /Can't read/],
    ["an unknown agent", work("zed"), /"x" uses "zed"/],
    [
      "something that isn't a model name",
      work("a").replace('model = "m"', 'model = "m & calc"'),
      /letters, digits/,
    ],
    [
      "a link that isn't https",
      work("a").replace("https://", "javascript://"),
      /Fix routes.toml/,
    ],
  ])("%s", async (_what, text, message) => {
    write(text);
    expect((await map.view()).problem).toMatch(message);
  });

  it("a missing file, or an assistant that can't be started", async () => {
    write(work("b"));
    await expect(map.agentFor("x")).rejects.toThrow(/can open B/);
    rmSync(file());
    expect((await map.view()).problem).toMatch(/no routes.toml/);
  });
});
