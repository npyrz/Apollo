import {
  dashboardFeeds,
  type DashboardCard,
  type DashboardData,
  type DashboardFeed,
  type DashboardWeather,
} from "@apollo-hub/shared";
import { z } from "zod";
import type { Config } from "./config.js";

const imageName =
  /^(?:news-[a-f0-9]{20}|spark-[A-Z0-9]{1,16}-[a-f0-9]{10})\.png$/;
const text = z.string().trim().max(500);
const optional = text.nullish().catch(null);
const number = z.number().nullish().catch(null);
const card = z.object({
  title: text.min(1),
  detail: optional,
  sym: optional,
  name: optional,
  price: optional,
  value: optional,
  label: optional,
  league: optional,
  status: optional,
  change: number,
  pct: number,
  img: optional,
  spark: optional,
  level: z.enum(["ok", "minor", "major", "unknown"]).nullish().catch(null),
});
const envelope = z.object({
  cards: z.array(z.unknown()),
  fetchedAt: z.number(),
});
const panel = z.looseObject({ serverTime: z.number() });
const forecast = z.object({
  current: z.object({
    temperature_2m: z.number(),
    apparent_temperature: z.number(),
    is_day: z.literal([0, 1]),
    weather_code: z.number(),
  }),
  daily: z.object({
    temperature_2m_max: z.tuple([z.number()]),
    temperature_2m_min: z.tuple([z.number()]),
  }),
  hourly: z.object({
    time: z.array(z.iso.datetime({ local: true, precision: -1 })),
    temperature_2m: z.array(z.number().nullable()),
    weather_code: z.array(z.number().nullable()),
    is_day: z.array(z.literal([0, 1]).nullable()).optional(),
  }),
});

function display(feed: DashboardFeed, raw: unknown): DashboardCard[] {
  const result = card.safeParse(raw);
  if (!result.success) return [];
  const row = result.data;
  const quote = feed === "stocks" || feed === "crypto";
  const allowance = feed === "ai" && row.pct != null;
  const image = row.img ?? row.spark;
  return [
    {
      title: allowance
        ? (row.label ?? row.title)
        : quote || feed === "scores"
          ? (row.sym ?? row.title)
          : row.title,
      detail: quote
        ? (row.detail ?? row.name ?? "")
        : feed === "scores"
          ? [row.league, row.status].filter(Boolean).join(" · ") ||
            row.detail ||
            ""
          : (row.detail ?? ""),
      value: quote && row.price ? `$${row.price}` : (row.value ?? null),
      change: row.change ?? null,
      image: image && imageName.test(image) ? image : null,
      remaining:
        allowance && row.pct != null
          ? Math.min(100, Math.max(0, row.pct))
          : null,
      level: row.level ?? null,
    },
  ];
}

/** Reads a small reply, and gives up on a slow, large or redirected one. */
export async function bytes(
  url: URL,
  mime: string,
  max: number,
): Promise<Buffer> {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  if (
    !response.ok ||
    response.headers.get("content-type")?.split(";")[0] !== mime
  ) {
    await response.body?.cancel();
    throw new Error("Dashboard source unavailable.");
  }
  const stream = response.body;
  if (!stream) throw new Error("Dashboard source empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > max) throw new Error("Dashboard response too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function json(url: URL): Promise<unknown> {
  return JSON.parse(
    (await bytes(url, "application/json", 512_000)).toString("utf8"),
  ) as unknown;
}

function cached<T>(
  read: () => Promise<T>,
  ms: number,
): () => Promise<T | null> {
  let loading: Promise<T | null> | undefined;
  let latest: T | null = null;
  let next = 0;
  return () => {
    if (loading) return loading;
    if (Date.now() < next) return Promise.resolve(latest);
    loading = read()
      .catch(() => null)
      .then((result) => {
        latest = result;
        next = Date.now() + (result === null ? 5000 : ms);
        loading = undefined;
        return result;
      });
    return loading;
  };
}

export class DashboardSources {
  private readonly panelData;
  private readonly weather;

  constructor(private readonly config: Config["dashboard"]) {
    this.panelData = cached(async () => {
      const relay = config.relay;
      if (!relay) return null;
      const url = new URL(`/panel/${relay.key}`, relay.origin);
      if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
        url.searchParams.set("viewer", "dashboard");
      const raw = panel.parse(await json(url));
      const feeds: DashboardData["feeds"] = {};
      for (const name of dashboardFeeds) {
        const feed = envelope.safeParse(raw[name]);
        if (!feed.success) continue;
        const age = raw.serverTime - feed.data.fetchedAt;
        if (age < -60 || age > (name === "ai" ? 86_400 : 2700)) continue;
        const cards = feed.data.cards
          .slice(0, 40)
          .flatMap((item) => display(name, item));
        if (cards.length) feeds[name] = cards;
      }
      return feeds;
    }, 15_000);
    this.weather = cached(async (): Promise<DashboardWeather | null> => {
      const location = config.location;
      if (!location) return null;
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.search = new URLSearchParams({
        latitude: String(location.latitude),
        longitude: String(location.longitude),
        current: "temperature_2m,apparent_temperature,weather_code,is_day",
        daily: "temperature_2m_min,temperature_2m_max",
        hourly: "temperature_2m,weather_code,is_day",
        forecast_hours: "6",
        forecast_days: "1",
        temperature_unit: location.unit === "F" ? "fahrenheit" : "celsius",
        timezone: "auto",
      }).toString();
      const { current, daily, hourly } = forecast.parse(await json(url));
      return {
        city: location.city,
        unit: location.unit,
        temperature: current.temperature_2m,
        feelsLike: current.apparent_temperature,
        high: daily.temperature_2m_max[0],
        low: daily.temperature_2m_min[0],
        code: current.weather_code,
        day: current.is_day === 1,
        forecast: hourly.time.slice(0, 6).flatMap((time, i) => {
          const temperature = hourly.temperature_2m[i];
          const code = hourly.weather_code[i];
          const day = (hourly.is_day?.[i] ?? current.is_day) === 1;
          return temperature == null || code == null
            ? []
            : [{ time: time.slice(11, 16), temperature, code, day }];
        }),
      };
    }, 300_000);
  }

  async snapshot(): Promise<DashboardData> {
    const [feeds, weather] = await Promise.all([
      this.panelData(),
      this.weather(),
    ]);
    return {
      relay: !this.config.relay
        ? "unconfigured"
        : feeds
          ? "connected"
          : "unavailable",
      feeds: feeds ?? {},
      weather,
      weatherConfigured: !!this.config.location,
    };
  }

  async image(name: string): Promise<Buffer | null> {
    const relay = this.config.relay;
    if (!relay || !imageName.test(name)) return null;
    return bytes(
      new URL(`/m/${relay.key}/${name}`, relay.origin),
      "image/png",
      512_000,
    ).catch(() => null);
  }
}
