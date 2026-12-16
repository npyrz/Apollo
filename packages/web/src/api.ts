/** Every call to the hub goes through here, so failures read the same way. */
export class HubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function call<T>(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
  } catch {
    throw new HubError(0, "Can't reach Apollo. Is the hub running?");
  }
  // A proxy in front of a stopped hub answers with a web page, not JSON.
  const data = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  if (!response.ok || data === null)
    throw new HubError(
      response.status,
      data?.error ?? "Can't reach Apollo. Is the hub running?",
    );
  return data as T;
}

export const message = (e: unknown): string =>
  e instanceof Error ? e.message : "Something went wrong.";
