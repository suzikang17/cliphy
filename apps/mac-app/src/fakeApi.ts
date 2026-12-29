// Made-up answers for the app's API calls, so its screens can be drawn
// without a network or an account: in the CI pictures and in `preview`.
// Everything here is invented.

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

/** A short silent recording, so the voice note's player has something real to load. */
function silentWav(seconds = 1, rate = 8000): string {
  const samples = seconds * rate;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples * 2, 40);
  return `data:audio/wav;base64,${buf.toString("base64")}`;
}
const SILENCE = silentWav();

const clip = (id: string, over: Record<string, unknown>) => ({
  id,
  status: "completed",
  tags: [],
  createdAt: day(-0.1),
  updatedAt: day(-0.1),
  ...over,
});

const voiceNote = clip("clip-voice", {
  sourceType: "voice",
  videoTitle: "Ask for the new price list before Friday",
  content: "Ask for the new price list before Friday. Also the footer still says last year.",
  summaryJson: {
    summary: "Two follow-ups: get the price list by Friday and fix the footer year.",
    keyPoints: [],
    timestamps: [],
  },
  category: "idea",
  tags: ["follow-up"],
  suggestedTags: ["pricing"],
  sourceMetadata: { storagePath: "voice/preview/a.wav", seconds: 1, audioUrl: SILENCE },
});

// Pictures for the image, post and link cards. They come from picsum.photos,
// so these cards need the network; the rest of the preview doesn't.
const photo = (seed: string, w: number, h: number) =>
  `https://picsum.photos/seed/${seed}/${w}/${h}`;

const library = [
  clip("clip-image", {
    sourceType: "image",
    heroImageUrl: photo("porch", 600, 800),
    excerpt: "Porch at dusk, warm string lights",
    sourceMetadata: { kind: "visual", storagePath: "p/1.jpg", width: 600, height: 800 },
  }),
  clip("clip-tweet", {
    sourceType: "tweet",
    author: "maren.studio",
    content: "Finished the kitchen shoot today. The north light does all the work.",
    sourceMetadata: {
      handle: "maren.studio",
      avatarUrl: photo("maren", 96, 96),
      media: [{ type: "photo", url: photo("kitchen", 800, 600) }],
    },
  }),
  voiceNote,
  clip("clip-web", {
    sourceType: "web",
    videoTitle: "Small houses with big kitchens",
    sourceUrl: "https://example.com/small-houses",
    heroImageUrl: photo("house", 800, 500),
    excerpt: "Twelve floor plans that give the kitchen the best light in the house.",
    sourceMetadata: { kind: "article", siteName: "Dwell", readingTimeMin: 6 },
  }),
  clip("clip-youtube", {
    sourceType: "youtube",
    videoId: "jNQXAC9IVRw",
    videoTitle: "Me at the zoo",
    videoChannel: "jawed",
    tags: ["history"],
  }),
  clip("clip-note", {
    sourceType: "note",
    videoTitle: "Idea: a gallery page for the porch shoot",
    content: "Idea: a gallery page for the porch shoot, with captions under each picture.",
    summaryJson: {
      summary: "A gallery page idea for the porch shoot.",
      keyPoints: [],
      timestamps: [],
    },
    category: "idea",
  }),
  clip("clip-new", {
    sourceType: "voice",
    videoTitle: "Voice note",
    content: "",
    status: "processing",
    sourceMetadata: { storagePath: "voice/preview/b.wav", seconds: 4, audioUrl: SILENCE },
  }),
];

const ROUTES: [RegExp, unknown][] = [
  [/^\/api\/auth\/me$/, { user: { id: "user-1", email: "maren@example.com", plan: "pro" } }],
  [/^\/api\/queue$/, { items: library }],
  [/^\/api\/usage$/, { usage: { used: 3, limit: 100, plan: "pro" } }],
  [/^\/api\/summaries$/, { summaries: library }],
  [/^\/api\/summaries\/clip-new$/, { summary: library.find((c) => c.id === "clip-new") }],
  [/^\/api\/summaries\/[^/]+$/, { summary: voiceNote }],
  [/^\/api\/clips\/[^/]+\/related$/, { clips: [] }],
  [/^\/api\/digest$/, { items: [] }],
  [/^\/api\/subscriptions$/, { subscriptions: [] }],
  [/^\/api\/podcasts\/feeds$/, { feeds: [] }],
  [/^\/api\/keys$/, { keys: [] }],
  [/^\/api\/settings$/, { settings: {} }],
];

/** Stands in for Cliphy: answers reads with the data above and accepts every write. */
export async function fakeApi(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const found =
    request.method === "GET" ? ROUTES.find(([pattern]) => pattern.test(pathname)) : null;
  const body = found ? found[1] : request.method === "GET" ? null : { ok: true };
  return new Response(JSON.stringify(body ?? { error: "Not found" }), {
    status: body ? 200 : 404,
    headers: { "Content-Type": "application/json" },
  });
}
