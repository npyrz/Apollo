import type { WikiHit, WikiInfo } from "@apollo-hub/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { call, message } from "./api.js";
import { count, shortDate } from "./words.js";

export function WikiPage() {
  const [info, setInfo] = useState<WikiInfo | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<WikiHit[] | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    call<WikiInfo>("GET", "/wiki").then(setInfo, (e) => setProblem(message(e)));
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setHits(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      const path = `/wiki/search?q=${encodeURIComponent(query)}`;
      call<WikiHit[]>("GET", path).then(
        (found) => {
          if (!stale) setHits(found);
        },
        (e) => {
          if (!stale) setProblem(message(e));
        },
      );
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  // On a phone the page opens below the list, so bring it into view.
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open && matchMedia("(max-width: 719px)").matches)
      article.current?.scrollIntoView({ behavior: "smooth" });
  }, [open]);

  const show = useCallback(async (name: string) => {
    try {
      const page = await call<{ text: string }>("GET", `/wiki/pages/${name}`);
      setText(page.text);
      setOpen(name);
      setProblem("");
    } catch (e) {
      setProblem(message(e));
    }
  }, []);

  if (!info)
    return (
      <div className="page">
        <h1>Wiki</h1>
        {problem && <p className="problem">{problem}</p>}
      </div>
    );

  const total = info.indexTokens + info.pages.reduce((n, p) => n + p.tokens, 0);
  const page = info.pages.find((p) => p.name === open);
  const rows = hits ?? info.pages.map((p) => ({ ...p, line: p.summary }));

  return (
    <div className="page">
      <h1>Wiki</h1>
      <p className="lead">
        The notes your agents read before they start. They read the index first,
        then only the pages they need.
      </p>
      <div className="columns wide-right">
        <section>
          <input
            className="search"
            type="search"
            aria-label="Search the wiki"
            placeholder="Search the wiki"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="rows">
            {rows.map((p) => (
              <li key={p.name}>
                <button
                  className="page-row"
                  aria-current={p.name === open || undefined}
                  onClick={() => void show(p.name)}
                >
                  {p.title}
                  <small>{p.line}</small>
                </button>
              </li>
            ))}
          </ul>
          {rows.length === 0 && (
            <p className="quiet">
              {hits ? "No page mentions that." : "No pages yet."}
            </p>
          )}
          <p className="quiet">
            {count(info.pages.length, "page")}, about {total.toLocaleString()}{" "}
            tokens in all. Files are in <code>{info.folder}</code>
          </p>
        </section>
        <div>
          {problem && (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
          {page && (
            <article ref={article} className="card doc">
              <h2>{page.title}</h2>
              <p className="quiet">
                {page.updated
                  ? `Updated ${shortDate(page.updated)}`
                  : "No date"}
                , about {page.tokens} tokens
              </p>
              <Markdown
                components={{
                  a: ({ href = "", children }) => {
                    const name = /^(?:pages\/)?([a-z0-9-]+)\.md/.exec(
                      href,
                    )?.[1];
                    return name ? (
                      <button className="link" onClick={() => void show(name)}>
                        {children}
                      </button>
                    ) : (
                      <a href={href} target="_blank" rel="noreferrer">
                        {children}
                      </a>
                    );
                  },
                }}
              >
                {body(text)}
              </Markdown>
            </article>
          )}
          <section>
            <h2>Health</h2>
            {info.problems.length === 0 ? (
              <p className="quiet">
                No broken links, long pages, old dates or keys.
              </p>
            ) : (
              <ul className="rows">
                {info.problems.map((p) => (
                  <li key={p.file + p.text} className="row">
                    <i className="dot need" />
                    <span className="row-text">
                      {p.text}
                      <small>{p.file}</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/** The title and date are already shown above the page. */
function body(text: string): string {
  return text.replace(/^\s*# .*\n/, "").replace(/^Updated:.*$/m, "");
}
