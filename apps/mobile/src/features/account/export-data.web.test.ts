import type { AccountExport } from "@rastreio/shared";
import { saveAccountExport } from "./export-data.web";

const DATA: AccountExport = {
  exportedAt: "2026-12-18T15:00:00.000Z",
  account: {
    id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
    role: "shipper",
    name: null,
    email: "bia@example.com",
    createdAt: "2026-12-01T12:00:00.000Z",
    emailVerifiedAt: null,
    notifyByEmail: true,
  },
  consents: [{ kind: "terms", version: "draft", at: "2026-12-01T12:00:00.000Z" }],
  loads: [],
  devices: [],
  payments: [],
  credits: [],
};

const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

/** jsdom's Blob has no `text()` here: read it like the browser's download would. */
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe("export-data.web (AC-10.5)", () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (originalCreate === undefined) {
      Reflect.deleteProperty(URL, "createObjectURL");
    } else {
      Object.defineProperty(URL, "createObjectURL", originalCreate);
    }
    if (originalRevoke === undefined) {
      Reflect.deleteProperty(URL, "revokeObjectURL");
    } else {
      Object.defineProperty(URL, "revokeObjectURL", originalRevoke);
    }
  });

  it("AC-10.5 downloads the JSON in rastreio-facil-dados-AAAA-MM-DD.json and revokes the URL", async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 18, 12, 0, 0) });
    const createObjectURL = jest.fn((_blob: Blob) => "blob:rastreio");
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
    });
    const clicked: HTMLAnchorElement[] = [];
    const parents: (Node | null)[] = [];
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
      parents.push(this.parentNode);
    });

    await saveAccountExport(DATA);
    jest.useRealTimers();

    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe("rastreio-facil-dados-2026-12-18.json");
    expect(clicked[0]?.href).toBe("blob:rastreio");
    expect(parents[0]).toBe(document.body);
    expect(document.querySelector("a")).toBeNull();
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob?.type).toBe("application/json");
    if (blob === undefined) throw new Error("no blob");
    await expect(readBlob(blob)).resolves.toBe(JSON.stringify(DATA, null, 2));
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:rastreio");
  });
});
