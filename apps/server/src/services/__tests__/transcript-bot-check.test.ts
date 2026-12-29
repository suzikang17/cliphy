import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchViaProxy = vi.fn();
vi.mock("../../lib/proxy.js", () => ({ fetchViaProxy: (...a: unknown[]) => fetchViaProxy(...a) }));

const { fetchTranscript, isBotCheck, TranscriptNotAvailableError, YouTubeBotCheckError } =
  await import("../transcript.js");

const BOT = {
  playabilityStatus: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm you're not a bot" },
};
const PLAYABLE = {
  playabilityStatus: { status: "OK" },
  videoDetails: { title: "A video", author: "Someone", lengthSeconds: "60" },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [{ baseUrl: "https://yt.test/timedtext?v=1", languageCode: "en" }],
    },
  },
};
const CAPTIONS = '<transcript><text start="0" dur="2">Hello there</text></transcript>';

function answer(...players: unknown[]) {
  const queue = [...players];
  fetchViaProxy.mockImplementation(async (url: string) =>
    url.includes("timedtext")
      ? new Response(CAPTIONS)
      : Response.json(queue.length > 1 ? queue.shift() : queue[0]),
  );
}

describe("YouTube's bot check", () => {
  beforeEach(() => {
    fetchViaProxy.mockReset();
  });

  it("asks again, and reads the captions when the next answer lets us in", async () => {
    answer(BOT, PLAYABLE);
    const t = await fetchTranscript("abc");
    expect(t.text).toContain("Hello there");
    expect(fetchViaProxy.mock.calls.filter(([u]) => !String(u).includes("timedtext"))).toHaveLength(
      2,
    );
  });

  it("is a retryable error, never 'no captions', when every try is blocked", async () => {
    answer(BOT);
    const err = await fetchTranscript("abc").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(YouTubeBotCheckError);
    expect(err).not.toBeInstanceOf(TranscriptNotAvailableError);
    expect(fetchViaProxy).toHaveBeenCalledTimes(3);
  });

  it("still says 'no captions' for a video that has none", async () => {
    answer({ playabilityStatus: { status: "OK" } });
    await expect(fetchTranscript("abc")).rejects.toBeInstanceOf(TranscriptNotAvailableError);
  });

  it("is not an age or members-only wall", () => {
    expect(isBotCheck(BOT.playabilityStatus)).toBe(true);
    expect(isBotCheck({ status: "LOGIN_REQUIRED", reason: "Sign in to confirm your age" })).toBe(
      false,
    );
    expect(
      isBotCheck({
        status: "LOGIN_REQUIRED",
        reason: "Join this channel to get access to members-only content",
      }),
    ).toBe(false);
    expect(isBotCheck({ status: "OK" })).toBe(false);
  });
});
