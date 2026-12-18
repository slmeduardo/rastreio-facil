import { createContext } from "react";

/**
 * True inside the tab navigator: `ContentPage` then skips `Stack.Title`, so the mounted tabs do
 * not fight over the header title (the active tab's title is drawn by `AppTabs`).
 */
export const InTabsContext = createContext(false);
