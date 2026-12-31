import "../polyfills";
import "../global.css";
import { useEffect, useRef, useState } from "react";
import { Alert, AppState, View, Text, useColorScheme } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Stack, useRouter, useSegments } from "expo-router";
import { colors } from "@cliphy/shared";
import { useFonts } from "expo-font";
import { useShareIntent } from "expo-share-intent";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { peekStoredSession } from "../lib/storedSession";
import { prepareImage } from "../lib/uploadImage";
import { showQueueError } from "../lib/queueError";
import { registerForPushNotifications } from "../lib/notifications";
import * as Notifications from "expo-notifications";
import { shareOutbox } from "../lib/savedShares";
import { setUpShareSheet, takeQueuedShares } from "../lib/shareSheet";
import { DESKTOP, MAC_WINDOW } from "../lib/desktop";

export default function RootLayout() {
  const [session, setSession] = useState<Session | null>(null);
  const [initialized, setInitialized] = useState(false);
  const router = useRouter();
  const [savedNotice, setSavedNotice] = useState("");
  useEffect(() => {
    if (!savedNotice) return;
    const timer = setTimeout(() => setSavedNotice(""), 2500);
    return () => clearTimeout(timer);
  }, [savedNotice]);
  const segments = useSegments();

  // The Mac window is never signed in here: the Mac app holds the key.
  const signedIn = MAC_WINDOW || Boolean(session);

  const [fontsLoaded] = useFonts({
    /* eslint-disable @typescript-eslint/no-require-imports */
    DMSans: require("../assets/fonts/DMSans-Regular.ttf"),
    "DMSans-Medium": require("../assets/fonts/DMSans-Medium.ttf"),
    "DMSans-Bold": require("../assets/fonts/DMSans-Bold.ttf"),
    /* eslint-enable @typescript-eslint/no-require-imports */
  });

  useEffect(() => {
    // Start from the session saved on the phone, at once; getSession below
    // may first refresh an expired token over the network (lib/storedSession.ts).
    let settled = false;
    void peekStoredSession().then((saved) => {
      if (settled || !saved) return;
      setSession(saved);
      setInitialized(true);
    });
    supabase.auth
      .getSession()
      .then(({ data }) => {
        settled = true;
        setSession(data.session);
      })
      .catch((err) => {
        console.error("getSession failed:", err);
      })
      .finally(() => {
        setInitialized(true);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!initialized || !fontsLoaded) return;

    const inAuth = segments[0] === "(auth)";
    const atRoot = (segments as string[]).length === 0;
    // While on the password-reset screen, a recovery session exists but the user
    // hasn't set their new password yet — don't bounce them into the app.
    // reset.tsx navigates to Home itself once the password is updated.
    const onReset = (segments as string[])[1] === "reset";

    if (!signedIn && !inAuth) {
      router.replace("/(auth)/login");
    } else if (signedIn && (inAuth || atRoot) && !onReset) {
      // The app opens on Home.
      router.replace("/home");
    }
  }, [signedIn, initialized, fontsLoaded, segments, router]);

  // Register for push notifications when signed in
  useEffect(() => {
    if (!session || DESKTOP) return;
    registerForPushNotifications().catch(console.error);
  }, [session]);

  // Handle notification tap — navigate to summary
  useEffect(() => {
    if (DESKTOP) return;
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const { summaryId, type } = response.notification.request.content.data ?? {};
      if (summaryId) router.push(`/summary/${summaryId}`);
      // Sunday's. The older name is on notifications sent before.
      else if (type === "weekly_recap" || type === "video_digest") router.push("/weekly-digest");
    });

    return () => subscription.remove();
  }, [router]);

  // Handle share intent (YouTube links shared from other apps)
  const { shareIntent, resetShareIntent } = useShareIntent();

  // Guards against the share-intent effect re-entering while an enqueue is
  // in flight. expo-share-intent keeps `shareIntent` populated until reset, so
  // any re-render in that window would otherwise queue the same video again.
  const processingShareRef = useRef(false);

  // A shared link is stored on the phone and confirmed at once; the send to
  // the server follows in the background (lib/shareOutbox.ts).
  const saveSharedLink = (url: string) => {
    void shareOutbox
      .add(url)
      .then(() => {
        setSavedNotice("Saved on this phone · syncing to your library");
        return shareOutbox.flush();
      })
      .catch((err: unknown) => showQueueError(err));
  };

  // A shared picture, the same way: a resized copy is made in the app's own
  // storage (the shared original does not last), that copy is kept in the
  // outbox and confirmed, and the upload follows.
  const saveSharedImage = (uri: string) => {
    processingShareRef.current = true;
    void prepareImage(uri)
      .then(async (prepared) => {
        await shareOutbox.add(prepared, "image");
        setSavedNotice("Image saved · syncing to your library");
        return shareOutbox.flush();
      })
      .catch((err: unknown) => showQueueError(err))
      .finally(() => {
        processingShareRef.current = false;
      });
  };

  // Links still waiting from an earlier share (the app was put away, or there
  // was no network) go out when signed in and each time the app comes forward.
  // What the share sheet couldn't send itself joins them.
  useEffect(() => {
    if (!session || DESKTOP) return;
    const send = async () => {
      for (const item of takeQueuedShares()) await shareOutbox.add(item.url, item.kind);
      await shareOutbox.flush();
    };
    void send().catch(() => {});
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void send().catch(() => {});
    });
    return () => sub.remove();
  }, [session]);

  // The share sheet saves without opening the app once it holds a key for
  // this account (iOS).
  const shareSheetUser = session?.user.id ?? null;
  useEffect(() => {
    if (!shareSheetUser || DESKTOP) return;
    void setUpShareSheet(shareSheetUser).catch(() => {});
  }, [shareSheetUser]);

  useEffect(() => {
    const hasText = Boolean(shareIntent?.text);
    const hasFiles = Boolean(shareIntent?.files?.length);
    if ((!hasText && !hasFiles) || !session || processingShareRef.current) return;

    // A shared image (screenshot, photo) → upload + OCR pipeline.
    const sharedImage = shareIntent?.files?.find((f) => f.mimeType?.startsWith("image/"));
    if (sharedImage) {
      resetShareIntent();
      saveSharedImage(sharedImage.path);
      return;
    }

    // Snapshot the text and clear the intent synchronously *before* the async
    // enqueue, so a re-render can't re-fire this effect for the same share.
    const sharedText = shareIntent?.text;
    resetShareIntent();
    if (!sharedText) return;

    const urlMatch = sharedText.match(/https?:\/\/[^\s]+/);

    if (!urlMatch) {
      Alert.alert("No link found", "Share a link to save it to Cliphy.");
      return;
    }

    saveSharedLink(urlMatch[0]);
  }, [shareIntent, session, resetShareIntent]);

  const colorScheme = useColorScheme();
  const bg = colorScheme === "dark" ? colors.dark.surface : colors.light.surface;

  if (!fontsLoaded || !initialized) return null;

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: bg }}>
        {/* Root Stack (not Slot) so pushed screens like summary/[id] get the
            native iOS edge-swipe-back gesture. headerShown stays off — each
            group/screen owns its chrome. The auth gate uses router.replace, so
            Home sits at the stack root with nothing to swipe back to. */}
        <Stack
          screenOptions={{
            headerShown: false,
            gestureEnabled: true,
            contentStyle: { backgroundColor: bg },
          }}
        >
          {/* Sheets are declared here: set from inside the screen, the
              presentation changes after it has opened, which iOS mishandles. */}
          <Stack.Screen name="maps/new" options={{ presentation: "modal" }} />
          {/* The bar it opens from stays where it is. Not a fade: Apple's glass
              doesn't draw inside something see-through. */}
          <Stack.Screen name="search" options={{ animation: "none" }} />
        </Stack>
        {savedNotice ? (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              bottom: 90,
              left: 20,
              right: 20,
              padding: 16,
              borderRadius: 12,
              backgroundColor: "#222",
            }}
          >
            <Text accessibilityRole="alert" style={{ color: "white" }}>
              {savedNotice}
            </Text>
          </View>
        ) : null}
      </View>
    </SafeAreaProvider>
  );
}
