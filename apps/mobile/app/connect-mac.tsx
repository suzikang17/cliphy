import { useState } from "react";
import { View, Text, TextInput, Pressable, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { neon } from "@cliphy/shared";
import { claimMacCode } from "../lib/api";
import { formatPairCode, pairCodeComplete } from "../lib/pairCode";
import { errorText } from "../lib/errorText";
import { brutalShadowSm } from "../lib/theme";

/** Type the code the Mac app shows, so it can save to this account. */
export default function ConnectMacScreen() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function connect() {
    if (busy || !pairCodeComplete(code)) return;
    setBusy(true);
    setProblem(null);
    try {
      await claimMacCode(code);
      setDone(true);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-[#1e1e1e]">
      <View className="flex-row items-center px-1" style={{ minHeight: 48 }}>
        <Pressable
          onPress={() => router.back()}
          style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center" }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="chevron-back" size={24} color={neon[600]} />
        </Pressable>
      </View>
      <View className="px-6 pt-2 gap-4">
        <Text
          className="text-2xl font-bold text-[#111827] dark:text-white"
          style={{ fontFamily: "DMSans" }}
        >
          Connect a Mac
        </Text>
        {done ? (
          <Text
            className="text-base text-[#1f2937] dark:text-[#e5e7eb]"
            style={{ fontFamily: "DMSans", lineHeight: 22 }}
          >
            Connected. The Mac app can now save to your Library.
          </Text>
        ) : (
          <>
            <Text
              className="text-base text-[#1f2937] dark:text-[#e5e7eb]"
              style={{ fontFamily: "DMSans", lineHeight: 22 }}
            >
              Open Cliphy Helper on your Mac and type the code it shows.
            </Text>
            <TextInput
              value={code}
              onChangeText={(text) => setCode(formatPairCode(text))}
              onSubmitEditing={connect}
              placeholder="ABCD-EFGH"
              placeholderTextColor="#9ca3af"
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus
              accessibilityLabel="Code from the Mac"
              className="border-2 border-black dark:border-[#505050] rounded-lg px-4 text-[#111827] dark:text-white bg-white dark:bg-[#282828]"
              style={{ fontFamily: "DMSans", fontSize: 24, letterSpacing: 3, minHeight: 56 }}
            />
            {problem ? (
              <Text
                className="text-sm text-red-700 dark:text-red-400"
                style={{ fontFamily: "DMSans" }}
              >
                {problem}
              </Text>
            ) : null}
            <Pressable
              onPress={connect}
              disabled={busy || !pairCodeComplete(code)}
              className="border-2 border-black dark:border-[#505050] rounded-lg items-center justify-center"
              style={{
                minHeight: 48,
                backgroundColor: pairCodeComplete(code) ? neon[600] : "#e5e7eb",
                ...brutalShadowSm(),
              }}
              accessibilityRole="button"
              accessibilityLabel="Connect"
            >
              {busy ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text
                  className={`font-bold text-base ${pairCodeComplete(code) ? "text-white" : "text-[#6b7280]"}`}
                  style={{ fontFamily: "DMSans" }}
                >
                  Connect
                </Text>
              )}
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}
