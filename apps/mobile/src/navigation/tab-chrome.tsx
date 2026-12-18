import { useFocusEffect } from "expo-router";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

type Hold = { token: symbol };

type ChromeActions = {
  hold(token: symbol): void;
  release(token: symbol): void;
};

const ChromeActionsContext = createContext<ChromeActions | null>(null);
const TabsHiddenContext = createContext(false);

/** Lets the screen of a tab hide the bar (the trip is full screen) and bring it back on unmount. */
export function TabChromeProvider({ children }: { children: ReactNode }) {
  const [held, setHeld] = useState<readonly Hold[]>([]);
  const actions = useMemo<ChromeActions>(
    () => ({
      hold(token) {
        setHeld((current) =>
          current.some((item) => item.token === token) ? current : [...current, { token }],
        );
      },
      release(token) {
        setHeld((current) => {
          const next = current.filter((item) => item.token !== token);
          return next.length === current.length ? current : next;
        });
      },
    }),
    [],
  );
  return (
    <ChromeActionsContext.Provider value={actions}>
      <TabsHiddenContext.Provider value={held.length > 0}>{children}</TabsHiddenContext.Provider>
    </ChromeActionsContext.Provider>
  );
}

/** `AppTabs` reads it to hide the `TabBar` without unmounting the triggers. */
export function useTabsHidden(): boolean {
  return useContext(TabsHiddenContext);
}

/**
 * Asks the tab shell to hide its bar while `hidden` is true and this screen has focus. Turning it
 * false or unmounting shows the bar again; leaving the tab also releases it.
 */
export function useHideTabs(hidden: boolean): void {
  const actions = useContext(ChromeActionsContext);
  useFocusEffect(
    useCallback(() => {
      if (!hidden || actions === null) {
        return;
      }
      const token = Symbol("tabs-hidden");
      actions.hold(token);
      return () => actions.release(token);
    }, [hidden, actions]),
  );
}
