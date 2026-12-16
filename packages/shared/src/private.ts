/**
 * Finds keys and personal details in text.
 *
 * Two callers: the check that runs before this public repo accepts a change,
 * and the wiki check, because wiki pages are read by every agent. It reports
 * where and what kind, never the value: the report itself gets pasted around.
 */
export interface PrivateMatch {
  line: number;
  kind: string;
}

const KEYS: readonly (readonly [kind: string, pattern: RegExp])[] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["API key", /\bsk-[\w-]{20,}/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{40,})/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Slack token", /\bxox[abprs]-[\w-]{10,}/],
  ["Google key", /\bAIza[\w-]{35}/],
  ["Tailscale key", /\btskey-[a-z]+-\w+/],
  ["Apollo key", /\bapollo_[A-Za-z0-9_-]{30,}/],
  ["signed token", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+/],
];

/** Placeholder names that docs and tests may use. */
const EXAMPLE_PEOPLE = new Set(["you", "name", "me", "sam", "public"]);

const OCTET = String.raw`(?:\d{1,3})`;
const PRIVATE_ADDRESS = new RegExp(
  String.raw`(?<![\d.])(?:10\.${OCTET}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.${OCTET}\.${OCTET}(?![\d.])`,
);

/** Keys only. This is what the wiki check uses: home paths are normal there. */
export function findKeys(text: string): PrivateMatch[] {
  return scan(text, (line) =>
    KEYS.filter(([, pattern]) => pattern.test(line)).map(([kind]) => kind),
  );
}

/**
 * Keys, plus anything that points at a real person's setup.
 *
 * `words` are names only you would recognise as private, such as a machine
 * name. They're passed in because listing them here would publish them.
 */
export function findPrivate(
  text: string,
  words: readonly string[] = [],
): PrivateMatch[] {
  const lowered = words.map((w) => w.trim().toLowerCase()).filter(Boolean);
  return [
    ...findKeys(text),
    ...scan(text, (line) => {
      const kinds: string[] = [];
      if (PRIVATE_ADDRESS.test(line)) kinds.push("private address");
      for (const m of line.matchAll(/\b([\w-]+)\.ts\.net\b/gi)) {
        if (m[1]?.toLowerCase() !== "example") kinds.push("tailnet name");
      }
      for (const m of line.matchAll(
        /(?:[\\/]Users|\/home)[\\/]+([A-Za-z][\w.-]*)/g,
      )) {
        if (!EXAMPLE_PEOPLE.has(m[1]?.toLowerCase() ?? ""))
          kinds.push("home folder");
      }
      for (const m of line.matchAll(/[\w.+-]+@((?:[\w-]+\.)+[a-z]{2,})\b/gi)) {
        if (!isExampleDomain(m[1] ?? "")) kinds.push("email address");
      }
      const low = line.toLowerCase();
      if (lowered.some((w) => low.includes(w))) kinds.push("private word");
      return kinds;
    }),
  ].sort((a, b) => a.line - b.line);
}

function isExampleDomain(domain: string): boolean {
  const d = domain.toLowerCase();
  return /(?:^|\.)example\.(?:com|org|net)$/.test(d) || /^noreply\./.test(d);
}

function scan(
  text: string,
  find: (line: string) => readonly string[],
): PrivateMatch[] {
  return text
    .split("\n")
    .flatMap((line, i) =>
      [...new Set(find(line))].map((kind) => ({ line: i + 1, kind })),
    );
}
