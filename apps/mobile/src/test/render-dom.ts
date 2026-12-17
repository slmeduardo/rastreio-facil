import { act, type ReactElement } from "react";

// Project `web` (jsdom): renders with react-native-web and reads the ARIA attributes straight from
// the DOM. Importing this file registers the cleanup that unmounts after every test.

// react-dom has no type declarations here; type the one function used.
type Root = { render(element: ReactElement): void; unmount(): void };
type CreateRoot = (container: Element) => Root;
const { createRoot } = jest.requireActual<{ createRoot: CreateRoot }>("react-dom/client");

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

export type Mounted = { container: HTMLDivElement; root: Root };

const mounted: Mounted[] = [];

/** Renders `element` into a new container attached to the document, inside `act`. */
export async function mount(element: ReactElement): Promise<Mounted> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const result = { container, root };
  mounted.push(result);
  await act(async () => {
    root.render(element);
  });
  return result;
}

/** Clicks `element` inside `act`, so the state update settles. */
export async function click(element: Element): Promise<void> {
  await act(async () => {
    (element as HTMLElement).click();
  });
}

afterEach(async () => {
  for (const { container, root } of mounted.splice(0)) {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
});
