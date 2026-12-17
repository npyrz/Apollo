export const dashboardFeeds = [
  "ai",
  "scores",
  "stocks",
  "crypto",
  "fng",
  "positions",
  "markets",
  "status",
  "marketnews",
  "local",
  "news",
  "tech",
  "sports",
  "ainews",
  "hn",
] as const;

export type DashboardFeed = (typeof dashboardFeeds)[number];

export interface DashboardCard {
  title: string;
  detail: string;
  value: string | null;
  change: number | null;
  image: string | null;
  remaining: number | null;
  level: "ok" | "minor" | "major" | "unknown" | null;
}

export interface DashboardWeather {
  city: string;
  unit: "F" | "C";
  temperature: number;
  feelsLike: number;
  high: number;
  low: number;
  code: number;
  day: boolean;
  forecast: { time: string; temperature: number; code: number; day: boolean }[];
}

export interface DashboardData {
  relay: "unconfigured" | "unavailable" | "connected";
  feeds: Partial<Record<DashboardFeed, DashboardCard[]>>;
  weather: DashboardWeather | null;
  weatherConfigured: boolean;
}
