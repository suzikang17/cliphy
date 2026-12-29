import { Tabs } from "expo-router";
import { getTheme } from "../../lib/theme";
import { TabBar } from "../../components/TabBar";

export default function TabLayout() {
  const theme = getTheme();

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: theme.surface } }}
    >
      <Tabs.Screen name="index" options={{ title: "Library" }} />
      {/* Still routable, no longer tabs: reached from Library and the avatar. */}
      <Tabs.Screen name="subscriptions" options={{ href: null }} />
      <Tabs.Screen name="podcasts" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
