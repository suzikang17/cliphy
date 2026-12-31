import { SafeAreaView } from "react-native-safe-area-context";
import { useClips } from "../../lib/useClips";
import { BottomBar, useBar } from "../../components/BottomBar";
import { TopicsList } from "../../components/TopicsList";
import { TopBar, usePalette } from "../../components/mapsUi";

export default function TopicsScreen() {
  const p = usePalette();
  const bar = useBar();
  // For the topics' small pictures.
  const { items } = useClips();
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title="Topics" />
      <TopicsList clips={items} onScroll={bar.onScroll} />
      <BottomBar compact={bar.compact} />
    </SafeAreaView>
  );
}
