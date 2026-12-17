import { once } from "node:events";
import { createServer } from "node:http";
import { expect, it } from "vitest";
import { testHub } from "./testing.js";

it("keeps relay data and images behind a browser session", async () => {
  const key = "ab".repeat(24);
  const image = "news-1234567890abcdef1234.png";
  const used: string[] = [];
  const relay = createServer((request, response) => {
    const path = request.url ?? "";
    used.push(path);
    if (path === `/panel/${key}?viewer=dashboard`) {
      // CleanYourRoku's names and timestamps, with the content replaced.
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          serverTime: 1_750_000_000,
          news: {
            fetchedAt: 1_749_999_990,
            cards: [
              { title: "Example story", detail: "Example News", img: image },
            ],
          },
          scores: { fetchedAt: 1_749_000_000, cards: [{ title: "Old score" }] },
          stocks: {
            fetchedAt: 1_750_000_000,
            cards: [
              { title: "Sample stock", detail: "Quote", spark: "../secret" },
            ],
          },
          videos: ["sample-dash"],
          music: key,
        }),
      );
    } else if (path === `/m/${key}/${image}`) {
      response.setHeader("content-type", "image/png");
      response.end(Buffer.from([137, 80, 78, 71]));
    } else {
      response.writeHead(404).end();
    }
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  const address = relay.address();
  if (typeof address !== "object" || address === null)
    throw new Error("No relay");
  const t = await testHub((config) => {
    config.dashboard.relay = {
      origin: `http://127.0.0.1:${address.port}`,
      key,
    };
  });
  try {
    expect((await t.call("GET", "/api/dashboard")).status).toBe(401);
    expect((await t.call("GET", `/api/dashboard/image/${image}`)).status).toBe(
      401,
    );
    expect(used).toEqual([]);
    await t.signIn();
    const status = await t.call("GET", "/api/dashboard");
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({
      relay: "connected",
      feeds: {
        news: [{ title: "Example story", image }],
        stocks: [{ title: "Sample stock", image: null }],
      },
      weather: null,
    });
    expect(status.body.feeds.scores).toBeUndefined();
    expect(JSON.stringify(status.body)).not.toContain(key);
    expect(JSON.stringify(status.body)).not.toContain("sample-dash");
    const pic = await t.call("GET", `/api/dashboard/image/${image}`);
    expect(pic.status).toBe(200);
    expect(pic.headers.get("content-type")).toBe("image/png");
    expect(
      (await t.call("GET", "/api/dashboard/image/secret.jpg")).status,
    ).toBe(404);
    expect((await t.call("GET", "/api/dashboard")).status).toBe(200);
    expect(used).toEqual([
      `/panel/${key}?viewer=dashboard`,
      `/m/${key}/${image}`,
    ]);
  } finally {
    await t.remove();
    relay.close();
    await once(relay, "close");
  }
});

it("keeps Apollo usable without the optional relay", async () => {
  const t = await testHub();
  try {
    await t.signIn();
    expect((await t.call("GET", "/api/dashboard")).body).toEqual({
      relay: "unconfigured",
      feeds: {},
      weather: null,
      weatherConfigured: false,
    });
    expect((await t.call("GET", "/api/state")).status).toBe(200);
  } finally {
    await t.remove();
  }
});
