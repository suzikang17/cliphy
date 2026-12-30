import { useState } from "react";
import { View, useWindowDimensions } from "react-native";
import type { Summary } from "@cliphy/shared";
import { neon, splitColumns } from "@cliphy/shared";
import { ClipCard } from "./ClipCard";
import { feedColumns } from "../lib/libraryLayout";

export function MasonryFeed({
  items,
  onArchive,
}: {
  items: Summary[];
  onArchive?: (id: string) => void;
}) {
  // The grid's own width (the Mac app's side nav takes part of the window);
  // the window's until it has been measured.
  const window = useWindowDimensions();
  const [width, setWidth] = useState<number | null>(null);
  const columns = splitColumns(items, feedColumns(width ?? window.width));
  return (
    <View
      className="flex-row gap-3 px-4 py-4"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {columns.map((column, i) => (
        <View key={i} className="flex-1 gap-3">
          {column.map((c) =>
            c.readAt ? (
              <ClipCard key={c.id} item={c} onArchive={onArchive} />
            ) : (
              // Not opened yet (still in the Inbox): a small dot on the corner.
              <View key={c.id}>
                <ClipCard item={c} onArchive={onArchive} />
                <View
                  pointerEvents="none"
                  accessibilityLabel="Unread"
                  style={{
                    position: "absolute",
                    top: -3,
                    right: -3,
                    width: 12,
                    height: 12,
                    borderRadius: 6,
                    borderWidth: 2,
                    borderColor: "#ffffff",
                    backgroundColor: neon[600],
                  }}
                />
              </View>
            ),
          )}
        </View>
      ))}
    </View>
  );
}
