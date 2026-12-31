import { SafeAreaView } from "react-native-safe-area-context";
import { BottomBar, useBar } from "../components/BottomBar";
import { MapsList } from "../components/MapsList";
import { TopBar, usePalette } from "../components/mapsUi";

export default function CreatorsScreen() {
  const p = usePalette();
  const bar = useBar();
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: p.bg }}>
      <TopBar title="Creators" />
      <MapsList onScroll={bar.onScroll} />
      <BottomBar compact={bar.compact} />
    </SafeAreaView>
  );
}
