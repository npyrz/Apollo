import type {
  DashboardCard,
  DashboardData,
  DashboardFeed,
  DashboardWeather,
} from "@apollo-hub/shared";
import { useState, type CSSProperties } from "react";

type Feeds = DashboardData["feeds"];
type Options = readonly (readonly [DashboardFeed, string])[];
const headlines: Options = [
  ["marketnews", "Markets"],
  ["local", "Local"],
  ["news", "Top stories"],
];
const technology: Options = [
  ["tech", "Tech"],
  ["sports", "Sports"],
  ["ainews", "AI"],
  ["hn", "Hacker News"],
];
const markets: Options = [
  ["stocks", "Stocks"],
  ["crypto", "Crypto"],
];
const betting: Options = [
  ["positions", "Positions"],
  ["markets", "Live odds"],
];

export function RelayCards({ feeds }: { feeds: Feeds }) {
  const ai = feeds.ai ?? [];
  const limits = ai.filter((row) => row.remaining !== null);
  return (
    <>
      <section className="panel dashboard-card dashboard-usage">
        <h2>AI usage</h2>
        {limits.length > 0 && (
          <ul className="dashboard-meters">
            {limits.map((row) => (
              <li key={row.title} title={row.detail}>
                <div
                  className="dashboard-meter"
                  style={
                    { "--remaining": `${row.remaining}%` } as CSSProperties
                  }
                >
                  {row.remaining}%
                </div>
                <small>{row.title} left</small>
              </li>
            ))}
          </ul>
        )}
        <CardRows rows={ai.filter((row) => row.remaining === null)} limit={5} />
        {ai.length === 0 && <p className="quiet">No AI usage reported.</p>}
      </section>
      <section className="panel dashboard-card dashboard-scores">
        <h2>Scores</h2>
        <CardRows
          rows={feeds.scores ?? []}
          limit={3}
          empty="No scores from the relay."
        />
      </section>
      <div className="dashboard-news">
        <FeedPanel title="News" options={headlines} feeds={feeds} story />
        <FeedPanel
          title="Tech & sports"
          options={technology}
          feeds={feeds}
          story
        />
      </div>
      <FeedPanel
        title="Markets"
        options={markets}
        feeds={feeds}
        area="dashboard-quotes"
      />
      <FeedPanel
        title="Polymarket"
        options={betting}
        feeds={feeds}
        area="dashboard-bets"
      />
    </>
  );
}

function FeedPanel({
  title,
  options,
  feeds,
  area = "",
  story = false,
}: {
  title: string;
  options: Options;
  feeds: Feeds;
  area?: string;
  story?: boolean;
}) {
  const [picked, setPicked] = useState<DashboardFeed>();
  const available = options.filter(([key]) => (feeds[key]?.length ?? 0) > 0);
  const selected = available.find(([key]) => key === picked) ?? available[0];
  const rows = selected ? (feeds[selected[0]] ?? []) : [];
  return (
    <section className={`panel dashboard-card ${area}`}>
      <h2>{title}</h2>
      {available.length > 1 && (
        <div className="dashboard-filters" aria-label={`${title} feeds`}>
          {available.map(([key, label]) => (
            <button
              key={key}
              aria-pressed={selected?.[0] === key}
              onClick={() => setPicked(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <CardRows
        rows={rows}
        limit={story ? 3 : 6}
        story={story}
        empty="No recent data."
      />
      {selected?.[0] === "crypto" && (
        <CardRows rows={feeds.fng ?? []} limit={1} />
      )}
    </section>
  );
}

function CardRows({
  rows,
  limit,
  story = false,
  empty,
}: {
  rows: DashboardCard[];
  limit: number;
  story?: boolean;
  empty?: string;
}) {
  if (rows.length === 0) return empty ? <p className="quiet">{empty}</p> : null;
  return (
    <ul className={`dashboard-feed${story ? " stories" : ""}`}>
      {rows.slice(0, limit).map((row, i) => (
        <li key={`${i}-${row.title}`}>
          {row.image && (!story || i === 0) && (
            <img
              src={`/api/dashboard/image/${row.image}`}
              alt=""
              loading="lazy"
            />
          )}
          <div>
            <h3>{row.title}</h3>
            {row.detail && <small>{row.detail}</small>}
          </div>
          {(row.value || row.change !== null) && (
            <div className="dashboard-value">
              {row.value && <span>{row.value}</span>}
              {row.change !== null && (
                <small className={row.change >= 0 ? "gain" : "loss"}>
                  {row.change > 0 ? "+" : ""}
                  {row.change.toFixed(2)}%
                </small>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function WeatherCard({ weather }: { weather: DashboardWeather | null }) {
  const condition = sky(weather?.code ?? -1, weather?.day ?? true);
  return (
    <section className="panel dashboard-card dashboard-weather">
      <h2>{weather?.city ?? "Weather"}</h2>
      {weather ? (
        <>
          <div className="dashboard-temperature">
            <span>
              {Math.round(weather.temperature)}°{weather.unit}
            </span>
            <img src={`/dashboard/wx_${condition.icon}.png`} alt="" />
          </div>
          <p>
            {condition.label} · feels like {Math.round(weather.feelsLike)}°
          </p>
          <p className="quiet">
            High {Math.round(weather.high)}° · Low {Math.round(weather.low)}°
          </p>
          {weather.forecast.length > 0 && (
            <ul className="dashboard-forecast" aria-label="Hourly forecast">
              {weather.forecast.map((hour) => {
                const condition = sky(hour.code, hour.day);
                return (
                  <li key={hour.time}>
                    <small>{hour.time}</small>
                    <img
                      src={`/dashboard/wx_${condition.icon}.png`}
                      alt={condition.label}
                    />
                    <span>{Math.round(hour.temperature)}°</span>
                  </li>
                );
              })}
            </ul>
          )}
          <small>
            <a className="dashboard-credit" href="https://open-meteo.com/">
              Weather data by Open-Meteo
            </a>
          </small>
        </>
      ) : (
        <p className="quiet">Weather is temporarily unavailable.</p>
      )}
    </section>
  );
}

function sky(code: number, day: boolean): { label: string; icon: string } {
  if (code === 0) return { label: "Clear", icon: day ? "sun" : "moon" };
  if (code <= 2)
    return { label: "Partly cloudy", icon: day ? "partly" : "partly-night" };
  if (code === 3) return { label: "Overcast", icon: "cloud" };
  if (code <= 48) return { label: "Fog", icon: "fog" };
  if (code >= 95) return { label: "Thunderstorms", icon: "storm" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
    return { label: "Snow", icon: "snow" };
  return { label: code <= 57 ? "Drizzle" : "Rain", icon: "rain" };
}
