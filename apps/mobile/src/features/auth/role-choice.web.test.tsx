import type { UserRole } from "@rastreio/shared";
import { useState } from "react";
import { click, mount } from "@/test/render-dom";
import { RoleChoice } from "./role-choice";

// Project `web` (jsdom): renders with react-native-web and checks the ARIA attributes in the DOM.

function radio(container: Element, title: string): HTMLElement {
  const match = Array.from(container.querySelectorAll<HTMLElement>('[role="radio"]')).find((item) =>
    item.getAttribute("aria-label")?.startsWith(title),
  );
  if (match === undefined) throw new Error(`no radio ${title}`);
  return match;
}

function RolePicker() {
  const [role, setRole] = useState<UserRole | null>(null);
  return <RoleChoice value={role} onChange={setRole} />;
}

describe("RoleChoice ARIA states on the web", () => {
  it("exposes aria-checked false until one is picked, then follows the choice", async () => {
    const { container } = await mount(<RolePicker />);
    const shipper = () => radio(container, "Sou embarcador");
    const driver = () => radio(container, "Sou motorista");

    expect(shipper().getAttribute("aria-checked")).toBe("false");
    expect(driver().getAttribute("aria-checked")).toBe("false");

    await click(shipper());
    expect(shipper().getAttribute("aria-checked")).toBe("true");
    expect(driver().getAttribute("aria-checked")).toBe("false");

    await click(driver());
    expect(shipper().getAttribute("aria-checked")).toBe("false");
    expect(driver().getAttribute("aria-checked")).toBe("true");
  });
});
