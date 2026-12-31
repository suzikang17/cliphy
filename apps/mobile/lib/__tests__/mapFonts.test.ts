import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/** The screens built from components/mapsUi. */
const SCREENS = [
  "components/mapsUi.tsx",
  "components/MapsList.tsx",
  "components/TopicsList.tsx",
  "app/maps/new.tsx",
  "app/maps/[id].tsx",
  "app/maps/[id]/[idea].tsx",
  "app/maps/[id]/chat.tsx",
  "app/topics/[key].tsx",
  "app/weekly-digest.tsx",
  "components/WeekRows.tsx",
  "components/ThreadText.tsx",
  "app/home.tsx",
  "app/clips.tsx",
  "app/search.tsx",
  "app/creators.tsx",
  "app/topics/index.tsx",
  "components/BottomBar.tsx",
  "components/ClipRow.tsx",
  "components/ClipboardBanner.tsx",
];
const read = (f: string) => readFileSync(path.join(__dirname, "../..", f), "utf8");

describe("map, topic and inbox text", () => {
  it("picks bold by the font's name: the iPhone ignores a weight on this font", () => {
    const wrong = SCREENS.filter((f) => /fontWeight|font-(medium|semibold|bold)\b/.test(read(f)));
    expect(wrong).toEqual([]);
  });
  it("keeps to the scale of sizes", () => {
    const sizes = new Set(
      SCREENS.flatMap((f) => [...read(f).matchAll(/fontSize: (\d+)/g)].map((m) => Number(m[1]))),
    );
    expect([...sizes].filter((s) => ![12, 13, 14, 15, 16, 18, 20, 22].includes(s))).toEqual([]);
  });
});
