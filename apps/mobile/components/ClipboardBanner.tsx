import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Pressable, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ClipboardPasteButton } from "expo-clipboard";
import { neon } from "@cliphy/shared";
import {
  clipboardHasLink,
  linkIn,
  pasteButtonAvailable,
  readClipboardLink,
  shouldOffer,
} from "../lib/clipboard";
import { shareOutbox } from "../lib/savedShares";
import { BAR_HEIGHT, useBarBottom } from "./BottomBar";
import { BOLD, FONT, MEDIUM, usePalette } from "./mapsUi";

/** "Save the link you copied?", above the bottom bar, when the app comes back with one copied. */
export function ClipboardBanner({ onSaved }: { onSaved: () => void }) {
  const p = usePalette();
  const bottom = useBarBottom();
  const [clipboardBanner, setClipboardBanner] = useState(false);
  const bannerOpacity = useRef(new Animated.Value(0)).current;

  // A copied link, offered on opening without reading it (see lib/clipboard).
  const answeredAt = useRef<number | null>(null);

  function showBanner() {
    setClipboardBanner(true);
    Animated.timing(bannerOpacity, {
      toValue: 1,
      duration: 250,
      useNativeDriver: true,
    }).start();
  }

  function dismissBanner() {
    Animated.timing(bannerOpacity, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => setClipboardBanner(false));
  }

  function skipClipboard() {
    answeredAt.current = Date.now();
    dismissBanner();
  }

  // The link goes the way a shared one does: kept on the phone, then sent.
  async function saveCopiedLink(url: string | null) {
    answeredAt.current = Date.now();
    dismissBanner();
    if (!url) return;
    await shareOutbox.add(url, "link");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await shareOutbox.flush();
    onSaved();
  }

  useEffect(() => {
    const subscription = AppState.addEventListener("change", async (state) => {
      if (state !== "active") return;

      const hasLink = await clipboardHasLink();
      if (!shouldOffer({ hasLink, answeredAt: answeredAt.current, now: Date.now() })) return;
      showBanner();

      // Auto-dismiss after 8 seconds
      setTimeout(() => {
        dismissBanner();
      }, 8000);
    });

    return () => subscription.remove();
  }, []);

  if (!clipboardBanner) return null;
  return (
    <Animated.View
      style={{ opacity: bannerOpacity, bottom: bottom + BAR_HEIGHT + 12 }}
      className="absolute left-4 right-4"
    >
      <View
        className="flex-row items-center justify-between py-2 pl-4 pr-2"
        style={{
          borderWidth: 1,
          borderColor: p.cardLine,
          borderRadius: 26,
          backgroundColor: p.card,
        }}
      >
        <View className="flex-1 mr-3">
          <Text style={{ fontFamily: MEDIUM, fontSize: 14, color: p.text }}>
            Save the link you copied?
          </Text>
        </View>
        <View className="flex-row gap-2">
          <Pressable
            onPress={skipClipboard}
            style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          >
            <Text style={{ fontFamily: FONT, fontSize: 14, color: p.muted }}>Skip</Text>
          </Pressable>
          {pasteButtonAvailable ? (
            // Apple's button: pressing it is the permission, so iOS does not ask.
            <ClipboardPasteButton
              onPress={(data) => {
                void saveCopiedLink(data.type === "text" ? linkIn(data.text) : null);
              }}
              acceptedContentTypes={["url", "plain-text"]}
              displayMode="iconAndLabel"
              cornerStyle="capsule"
              backgroundColor={neon[600]}
              foregroundColor="#ffffff"
              style={{ height: 36, width: 96 }}
            />
          ) : (
            <Pressable
              onPress={() => {
                void readClipboardLink().then(saveCopiedLink);
              }}
              className="px-4 py-2 rounded-full"
              style={{ backgroundColor: neon[600], minHeight: 36, justifyContent: "center" }}
              accessibilityRole="button"
              accessibilityLabel="Save the copied link"
            >
              <Text className="text-white text-sm" style={{ fontFamily: BOLD }}>
                Add
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </Animated.View>
  );
}
