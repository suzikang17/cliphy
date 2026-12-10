import { useEffect, useRef, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { shareOutbox } from "../lib/savedShares";

/** Shortcuts can open com.cliphy.app://quick-save?url=<URL-encoded clipboard>. */
export default function QuickSave() {
  const { url } = useLocalSearchParams<{ url?: string }>();
  const router = useRouter();
  const saved = useRef<string | null>(null);
  const [message, setMessage] = useState("Saving…");
  useEffect(() => {
    if (!url || !/^https?:\/\/\S+$/.test(url)) {
      setMessage("No valid link supplied. Copy a post link first.");
      return;
    }
    if (saved.current === url) return;
    saved.current = url;
    void shareOutbox
      .add(url)
      .then(() => {
        setMessage(
          "Saved on this phone. You can return to X; Cliphy will sync when signed in and online.",
        );
        void shareOutbox.flush();
      })
      .catch(() => {
        saved.current = null;
        setMessage("Could not save on this phone. Please try sharing again.");
      });
  }, [url]);
  return (
    <View style={{ flex: 1, padding: 28, justifyContent: "center", backgroundColor: "#f9fafb" }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 28, fontWeight: "bold", marginBottom: 16 }}
      >
        Quick save
      </Text>
      <Text accessibilityRole="alert" style={{ fontSize: 16 }}>
        {message}
      </Text>
      <Pressable
        onPress={() => router.replace("/")}
        style={{ marginTop: 24, padding: 16, backgroundColor: "#7a3fb0", borderRadius: 12 }}
      >
        <Text style={{ color: "white" }}>Open Cliphy</Text>
      </Pressable>
    </View>
  );
}
