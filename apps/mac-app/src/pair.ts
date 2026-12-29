// Pairing with the phone: the Mac asks for a code and shows it, the owner
// types it into the phone (Settings → Connect a Mac), and the Mac, asking
// every few seconds with a secret only it holds, receives an API key.
//
//   POST /api/pair/start            → 201 { code, pollToken, expiresAt }
//   POST /api/pair/poll {pollToken} → { status: "waiting" }
//                                   | { status: "paired", apiKey, account }
//                                   | 410 { error }  (expired or already used)

export type Post = (url: string, body: unknown) => Promise<{ status: number; body: unknown }>;

export interface PairStart {
  code: string;
  pollToken: string;
  expiresAt: string;
}

export type PollAnswer =
  | { kind: "waiting" }
  | { kind: "paired"; apiKey: string; account: string | null }
  | { kind: "expired"; error: string };

/** The server's own message, or the one word "Error". */
export const errorOf = (body: unknown): string => {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" && error ? error : "Error";
};

const base = (apiUrl: string) => `${apiUrl.replace(/\/+$/, "")}/api/pair`;

/** Ask for a new code. Throws with the server's message when it refuses. */
export async function startPairing(apiUrl: string, post: Post): Promise<PairStart> {
  const res = await post(`${base(apiUrl)}/start`, {});
  const body = res.body as Partial<PairStart> | null;
  if (res.status !== 201 || !body?.code || !body.pollToken || !body.expiresAt) {
    throw new Error(errorOf(res.body));
  }
  return { code: body.code, pollToken: body.pollToken, expiresAt: body.expiresAt };
}

/**
 * Ask once whether the phone has entered the code. Anything that is not an
 * answer (a dropped connection, a server hiccup) throws, and is asked again.
 */
export async function pollPairing(
  apiUrl: string,
  pollToken: string,
  post: Post,
): Promise<PollAnswer> {
  const res = await post(`${base(apiUrl)}/poll`, { pollToken });
  if (res.status === 410) return { kind: "expired", error: errorOf(res.body) };
  const body = res.body as { status?: string; apiKey?: string; account?: string | null } | null;
  if (res.status === 200 && body?.status === "paired" && body.apiKey) {
    return { kind: "paired", apiKey: body.apiKey, account: body.account ?? null };
  }
  if (res.status === 200 && body?.status === "waiting") return { kind: "waiting" };
  throw new Error(errorOf(res.body));
}

/** A JSON POST with fetch, answering with the status and the parsed body. */
export const fetchPost =
  (doFetch: typeof fetch = fetch): Post =>
  async (url, body) => {
    const res = await doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
