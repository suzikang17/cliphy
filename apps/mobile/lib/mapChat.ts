import type { MapChatMessage, MapIdea, MapItem, MapPlatform } from "@cliphy/shared";

/** Who "Ask …" names: the first word of the account's name, else its @handle. */
export function askName(
  name: string | null | undefined,
  handle: string | null | undefined,
): string {
  const first = (name ?? "").trim().split(/\s+/)[0];
  if (first) return first;
  const h = (handle ?? "").trim().replace(/^@/, "");
  return h ? `@${h}` : "";
}

/** "Selling to local businesses" → "selling to local businesses"; "AI agents" stays. */
function lowerFirst(title: string): string {
  return /^[A-Z][a-z]/.test(title) ? title[0].toLowerCase() + title.slice(1) : title;
}

/** Three questions to start a chat with, from the map's first idea on its thesis. */
export function chatSuggestions(
  name: string,
  ideas: Pick<MapIdea, "title" | "aside">[],
  platform: MapPlatform | null,
): string[] {
  const idea = ideas.find((i) => !i.aside) ?? ideas[0];
  const take = idea
    ? `What's ${name ? `${name}'s` : "their"} take on ${lowerFirst(idea.title.trim())}?`
    : null;
  const first = platform === "youtube" ? "What should I watch first?" : "What should I read first?";
  return [take, first, "Where do they contradict themselves?"].filter((s): s is string => !!s);
}

/** An answer's sources by their mark number; ids with no item sent are left out. */
export function messageSources(
  message: Pick<MapChatMessage, "sourceIds">,
  items: Record<string, MapItem>,
): { n: number; item: MapItem }[] {
  return message.sourceIds.flatMap((id, i) => {
    const item = items[id];
    return item ? [{ n: i + 1, item }] : [];
  });
}

/** Items by id, the new ones over the old. */
export function indexItems(
  prev: Record<string, MapItem>,
  items: MapItem[],
): Record<string, MapItem> {
  const next = { ...prev };
  for (const item of items) next[item.id] = item;
  return next;
}
