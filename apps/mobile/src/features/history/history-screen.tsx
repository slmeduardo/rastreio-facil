import { ContentPage } from "@/components/content-page";
import { LoadList } from "@/features/load/load-list";

/** Header title; on the web, the tab title. */
const TITLE = "Cargas";

/** Histórico (spec 02): every load the shipper has, newest first. */
export function HistoryScreen() {
  return (
    <ContentPage title={TITLE}>
      <LoadList filter="all" />
    </ContentPage>
  );
}
