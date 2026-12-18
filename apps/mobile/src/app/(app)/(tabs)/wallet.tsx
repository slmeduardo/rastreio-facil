import { WalletScreen } from "@/features/wallet/wallet-screen";
import { RoleGate } from "@/navigation/role-gate";

export default function WalletRoute() {
  return (
    <RoleGate accountRole="driver">
      <WalletScreen />
    </RoleGate>
  );
}
