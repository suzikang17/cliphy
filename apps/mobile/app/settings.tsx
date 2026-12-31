import { View, Text, Pressable, ScrollView, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useEffect, useState } from "react";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { DESKTOP, MAC_WINDOW } from "../lib/desktop";
import { signOut } from "../lib/auth";
import { forgetShareSheet } from "../lib/shareSheet";
import { clearLibraryCache } from "../lib/libraryCache";
import { clearRecent } from "../lib/recentSearches";
import { supabase } from "../lib/supabase";
import { getUsage, createPortal } from "../lib/api";
import { brutalShadowSm } from "../lib/theme";
import { BOLD, TopBar } from "../components/mapsUi";
import { UpgradePrompt } from "../components/UpgradePrompt";
import { UsageBar } from "../components/UsageBar";
import type { UsageInfo } from "@cliphy/shared";

export default function SettingsScreen() {
  const [email, setEmail] = useState("");
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const plan = usage?.plan ?? "free";
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setEmail(data.session?.user.email ?? "");
    });
    getUsage()
      .then((res) => setUsage(res.usage))
      .catch(() => {});
  }, []);

  async function handleSignOut() {
    try {
      // While still signed in: the share sheet's key is revoked, and this
      // account's Library copy leaves the phone.
      const { data } = await supabase.auth.getSession();
      await forgetShareSheet().catch(() => {});
      await clearRecent();
      if (data.session?.user.id) await clearLibraryCache(data.session.user.id);
      await signOut();
    } catch (err: unknown) {
      Alert.alert("Error", err instanceof Error ? err.message : "Unknown error");
    }
  }

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-[#1e1e1e]">
      <TopBar title="Settings" />
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 12, paddingBottom: 48 }}
      >
        {/* The Mac window has no sign-in of its own: the Mac app's menu connects and disconnects. */}
        {MAC_WINDOW ? null : (
          <View
            className="border-2 border-black dark:border-[#505050] rounded-lg p-4 bg-[#f9fafb] dark:bg-[#282828] mb-6"
            style={brutalShadowSm()}
            accessibilityLabel={`Signed in as ${email}`}
          >
            <Text
              className="text-xs text-[#6b7280] dark:text-[#9ca3af] mb-1"
              style={{ fontFamily: "DMSans" }}
            >
              Signed in as
            </Text>
            <Text
              className="text-base font-bold text-[#111827] dark:text-white"
              style={{ fontFamily: "DMSans" }}
            >
              {email}
            </Text>
          </View>
        )}

        {usage ? (
          <View
            className="border-2 border-black dark:border-[#505050] rounded-lg bg-[#f9fafb] dark:bg-[#282828] mb-6"
            style={brutalShadowSm()}
          >
            <UsageBar usage={usage} className="p-4" />
          </View>
        ) : null}

        {plan === "free" ? (
          <UpgradePrompt />
        ) : (
          <Pressable
            onPress={async () => {
              try {
                const { url } = await createPortal();
                await WebBrowser.openBrowserAsync(url);
              } catch (err) {
                console.error("Portal error:", err);
              }
            }}
            className="px-4 py-3.5 border-2 border-black dark:border-[#505050] rounded-lg bg-[#f9fafb] dark:bg-[#282828] items-center mb-6"
            style={brutalShadowSm()}
            accessibilityRole="button"
            accessibilityLabel="Manage subscription"
          >
            <Text
              className="font-bold text-base text-[#111827] dark:text-white"
              style={{ fontFamily: "DMSans" }}
            >
              Manage Subscription
            </Text>
          </Pressable>
        )}

        <Pressable
          onPress={() => router.push("/subscriptions")}
          className="px-4 py-3.5 border-2 border-black dark:border-[#505050] rounded-lg bg-[#f9fafb] dark:bg-[#282828] items-center mb-6"
          style={brutalShadowSm()}
          accessibilityRole="button"
          accessibilityLabel="Following"
        >
          <Text className="text-base text-[#111827] dark:text-white" style={{ fontFamily: BOLD }}>
            Following
          </Text>
        </Pressable>

        {/* In the Mac window this is the Mac itself: nothing to connect. */}
        {DESKTOP ? null : (
          <Pressable
            onPress={() => router.push("/connect-mac")}
            className="px-4 py-3.5 border-2 border-black dark:border-[#505050] rounded-lg bg-[#f9fafb] dark:bg-[#282828] items-center mb-6"
            style={brutalShadowSm()}
            accessibilityRole="button"
            accessibilityLabel="Connect a Mac"
          >
            <Text
              className="font-bold text-base text-[#111827] dark:text-white"
              style={{ fontFamily: "DMSans" }}
            >
              Connect a Mac
            </Text>
          </Pressable>
        )}

        {MAC_WINDOW ? null : (
          <Pressable
            onPress={handleSignOut}
            className="px-4 py-3.5 border-2 border-black dark:border-[#505050] rounded-lg bg-red-100 dark:bg-red-950/30 items-center"
            style={brutalShadowSm()}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <Text
              className="font-bold text-base text-red-700 dark:text-red-400"
              style={{ fontFamily: "DMSans" }}
            >
              Sign Out
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
