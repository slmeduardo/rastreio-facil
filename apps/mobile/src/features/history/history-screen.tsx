import { ContentPage } from "@/components/content-page";
import { LoadSplitView } from "@/features/load/load-split-view";
import { useWideWeb } from "@/navigation/use-wide-web";

/** Header title; on the web, the tab title. */
const TITLE = "Cargas";

/** Histórico (spec 02): every load the shipper has, newest first. */
export function HistoryScreen() {
  const wideWeb = useWideWeb();
  if (wideWeb) {
    return <LoadSplitView kind="history" />;
  }
  return (
    <ContentPage title={TITLE}>
      <LoadSplitView kind="history" />
    </ContentPage>
  );
}
