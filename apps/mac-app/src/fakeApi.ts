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

const redditThread = clip("clip-reddit", {
  sourceType: "web",
  videoTitle: "Which kiln should I buy first for a small garage?",
  sourceUrl: "https://www.reddit.com/r/Pottery/comments/abc123/which_kiln/",
  author: "claypot",
  content: [
    "I have a normal outlet and about two square metres. Mostly mugs, some small bowls.",
    "u/ovenbird · 148 points\nBuy used, and check your outlet before you fall in love with one. A small 120 V kiln fires mugs fine.",
    "↳ u/slowglaze · 61 points\nThis. Mine was $400 from a school that was closing.",
    "↳↳ u/claypot · 9 points\nI hadn't thought of schools. Thank you!",
    "u/northkiln · 72 points\nGo bigger than you think. Everyone I know outgrew the small one in a year.\n\nThe electrician costs less than a second kiln.",
    "↳ u/ovenbird · 25 points\nOnly if you fire every week.",
  ].join("\n\n"),
  summaryJson: {
    summary:
      "Someone with a small garage and a normal outlet asks which kiln to start with. The thread lands on a used 120 V kiln for mugs, checked against the outlet first.",
    keyPoints: [
      "Check what your outlet can carry before choosing a kiln.",
      "Buy used: schools that close sell theirs for a few hundred dollars.",
    ],
    timestamps: [],
    contextSection: {
      title: "Where they disagree",
      icon: "",
      items: [
        "Some say start small; others say you outgrow it in a year, so pay the electrician once.",
      ],
    },
  },
  sourceMetadata: { kind: "reddit", siteName: "r/Pottery", commentCount: 5, score: 96 },
});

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
  redditThread,
  clip("clip-reddit-photo", {
    ...redditThread,
    id: "clip-reddit-photo",
    videoTitle: "First firing out of the garage kiln",
    heroImageUrl: photo("mugs", 600, 900),
  }),
  clip("clip-youtube", {
    sourceType: "youtube",
    videoId: "jNQXAC9IVRw",
    videoTitle: "Me at the zoo",
    videoChannel: "jawed",
    tags: ["history"],
    createdAt: day(-3),
    readAt: day(-2),
  }),
  clip("clip-note", {
    createdAt: day(-20),
    readAt: day(-19),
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

const mapIdea = (key: string, title: string, point: string, itemCount: number, aside = false) => ({
  key,
  title,
  point,
  mainPoints: ["Write the smallest version first.", "Ask five people before building."],
  itemCount,
  aside,
  startWith: [],
  tryIt: "Write your offer in one line and read it to someone.",
});
const accountMap = (id: string, name: string, handle: string, over: object = {}) => ({
  id,
  platform: "x",
  handle,
  name,
  avatarUrl: null,
  url: `https://x.com/${handle}`,
  scope: { mode: "latest", count: 100 },
  skipReplies: true,
  status: "ready",
  progress: null,
  error: null,
  itemCount: 100,
  duplicateCount: 0,
  thesis: "A small studio lasts by selling one clear thing well, and saying no to the rest.",
  ideas: [
    mapIdea("i1", "Sell one thing", "One offer people can repeat beats ten they can't.", 41),
    mapIdea("i2", "Price in public", "A price on the page saves both sides a week.", 27),
    mapIdea("i3", "Studio news", "Openings, moves and thanks.", 8, true),
  ],
  createdAt: day(-1),
  readyAt: day(-1),
  followed: false,
  checkedAt: null,
  newCount: 0,
  ...over,
});
const maps = [
  accountMap("map-1", "Maren Holt", "marenholt", {
    followed: true,
    checkedAt: day(0),
    newCount: 2,
  }),
  accountMap("map-2", "Alder House", "alderhouse", {
    status: "fetching",
    progress: "Reading threads, 0 of 64 posts",
    ideas: [],
    thesis: null,
  }),
  accountMap("map-3", "kiln_and_co", "kiln_and_co", {
    platform: "reddit",
    url: "https://www.reddit.com/user/kiln_and_co/",
    followed: true,
    checkedAt: day(0),
    newCount: 1,
    thesis: "Buy the kiln you'll fill, not the one you dream of, and learn it before you upgrade.",
    ideas: [
      mapIdea(
        "i1",
        "Buy used first",
        "A ten-year-old kiln with new elements fires like a new one.",
        34,
      ),
      mapIdea("i2", "Vent the room", "A fan and an open door are not ventilation.", 21),
    ],
  }),
];
const redditItem = (
  id: string,
  kind: string,
  title: string,
  text: string,
  score: number,
  isNew = false,
) => ({
  id,
  kind,
  url: "https://www.reddit.com/r/Pottery/comments/a1b2/first_kiln/",
  title,
  text,
  publishedAt: day(-1),
  likes: score,
  views: null,
  durationSeconds: null,
  thumbnailUrl: null,
  ideaKey: "i1",
  ...(isNew && { isNew: true }),
});
const redditItems = [
  redditItem(
    "t1_a",
    "comment",
    "Comment on “Which kiln should I buy first for a small garage?”",
    "Buy used. Budget for new elements and a meter, and check the lid for cracks before you pay.",
    142,
    true,
  ),
  redditItem(
    "t3_b",
    "post",
    "What two years of a second-hand kiln taught me",
    "I paid $400 for a 1998 Skutt and expected trouble. Here is what broke, what it cost, and what I'd check first.",
    1240,
  ),
];

const latestPost = (
  id: string,
  text: string,
  at: number,
  ideaKey: string | null,
  isNew = false,
) => ({
  id,
  kind: "tweet",
  url: `https://x.com/marenholt/status/${id}`,
  title: null,
  text,
  publishedAt: day(at),
  likes: 210,
  views: null,
  durationSeconds: null,
  thumbnailUrl: null,
  ideaKey,
  ...(isNew && { isNew: true }),
});
const latestPosts = [
  latestPost(
    "n1",
    "We dropped four services this year. Enquiries went up, because people could finally say what we do in one breath.",
    0,
    "i1",
    true,
  ),
  latestPost(
    "n2",
    "Put the number on the page. The people it scares off were never going to book.",
    0,
    "i2",
    true,
  ),
  latestPost("n3", "New studio, same door colour.", -2, "i3"),
  latestPost(
    "n4",
    "A question I ask before every yes: would I be glad to do this ten times?",
    -3,
    null,
  ),
];

const topic = (key: string, title: string, clipCount: number) => ({
  key,
  title,
  summary: `What your clips say about ${title.toLowerCase()}, together.`,
  clipCount,
  newCount: 0,
  clipIds: [],
});
const topics = {
  status: "ready",
  topics: [
    topic("pricing", "Pricing", 9),
    topic("planning", "Weekly planning", 12),
    topic("studios", "Small studios", 5),
    topic("light", "Kitchens and light", 7),
  ],
  refreshedAt: day(-1),
  error: null,
};
const inbox = {
  unread: library.slice(0, 3),
  suggestions: [
    {
      kind: "episode",
      id: "ep-1",
      title: "The slow studio",
      channel: "Slow Desk",
      url: "https://example.com/ep.mp3",
      publishedAt: day(-1),
      durationSeconds: 2400,
    },
  ],
  sources: { digest: true, podcasts: 1, youtube: 0 },
};

const week = {
  enabled: true,
  digestDate: day(0).slice(0, 10),
  recap: {
    weekStart: day(-7).slice(0, 10),
    weekEnd: day(0).slice(0, 10),
    intro:
      "You spent the week on how small studios price their work: one clear offer, a price on the page, and saying no early. Alongside it, kitchens and the light in them.",
    saved: 12,
    topics: [
      { key: "pricing", title: "Pricing", count: 5 },
      { key: "light", title: "Kitchens and light", count: 3 },
      { key: "studios", title: "Small studios", count: 2 },
    ],
    creators: [
      {
        mapId: "map-1",
        platform: "x",
        handle: "marenholt",
        name: "Maren Holt",
        avatarUrl: null,
        idea: "A small studio lasts by selling one clear thing well, and saying no to the rest.",
      },
    ],
    openFirst: [
      {
        clip: library.find((c) => c.id === "clip-web"),
        why: "Twelve plans, all about north light",
      },
      { clip: redditThread, why: "The short answer on buying a first kiln" },
    ],
  },
  items: [
    {
      id: "dv-1",
      videoId: "jNQXAC9IVRw",
      videoUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
      title: "How a two-person studio books a full year",
      channel: "Bench Notes",
      publishedAt: day(-2),
      summaryJson: {
        summary:
          "Two makers explain how one fixed offer and a waiting list filled their year without a single quote.",
        keyPoints: ["Publish the price.", "Open bookings twice a year."],
        timestamps: [],
      },
      becauseTitle: null,
      keptClipId: null,
    },
  ],
  episodes: inbox.suggestions,
};

const ROUTES: [RegExp, unknown][] = [
  [/^\/api\/queue\/counts$/, { clips: library.length, unread: 3 }],
  [/^\/api\/topics$/, topics],
  [/^\/api\/inbox$/, inbox],
  [/^\/api\/summaries\/search$/, { summaries: library.slice(0, 4) }],
  [/^\/api\/auth\/me$/, { user: { id: "user-1", email: "maren@example.com", plan: "pro" } }],
  [/^\/api\/queue$/, { items: library, nextOffset: null }],
  [/^\/api\/usage$/, { usage: { used: 3, limit: 100, plan: "pro" } }],
  [/^\/api\/maps$/, { maps }],
  [/^\/api\/maps\/[^/]+\/chat$/, { messages: [], items: [] }],
  [
    /^\/api\/maps\/map-3\/ideas\/[^/]+$/,
    { idea: { ...maps[2].ideas[0], startWith: [] }, items: redditItems },
  ],
  [
    /^\/api\/maps\/map-3$/,
    { map: maps[2], items: [], latest: redditItems, checks: "daily", checking: false },
  ],
  [
    /^\/api\/maps\/[^/]+\/ideas\/[^/]+$/,
    {
      idea: {
        ...maps[0].ideas[0],
        startWith: [{ id: "p1", why: "The whole method in one thread" }],
      },
      items: [
        {
          id: "p1",
          kind: "tweet",
          url: "https://x.com/marenholt/status/1",
          title: null,
          text: "How we got to one offer:\n\n1. We listed all nine.\n\n2. We asked who bought each twice.\n\n3. We kept the one with an answer.",
          publishedAt: day(-3),
          likes: 412,
          views: 21000,
          durationSeconds: null,
          thumbnailUrl: null,
          ideaKey: "i1",
        },
      ],
    },
  ],
  [/^\/api\/maps\/[^/]+\/seen$/, { seen: true }],
  [
    /^\/api\/maps\/[^/]+$/,
    { map: maps[0], items: [], latest: latestPosts, checks: "daily", checking: false },
  ],
  [/^\/api\/summaries$/, { summaries: library }],
  [/^\/api\/summaries\/clip-new$/, { summary: library.find((c) => c.id === "clip-new") }],
  [/^\/api\/summaries\/clip-reddit$/, { summary: redditThread }],
  [/^\/api\/summaries\/[^/]+$/, { summary: voiceNote }],
  [/^\/api\/clips\/[^/]+\/related$/, { clips: [] }],
  [/^\/api\/digest$/, week],
  [/^\/api\/subscriptions$/, { subscriptions: [] }],
  [/^\/api\/podcasts\/feeds$/, { feeds: [] }],
  [/^\/api\/keys$/, { keys: [] }],
  [/^\/api\/settings$/, { summaryLanguage: "en", creatorChecks: "daily" }],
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
