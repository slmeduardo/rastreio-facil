import { HistoryScreen } from "@/features/history/history-screen";
import { RoleGate } from "@/navigation/role-gate";

export default function HistoryRoute() {
  return (
    <RoleGate accountRole="shipper">
      <HistoryScreen />
    </RoleGate>
  );
}
