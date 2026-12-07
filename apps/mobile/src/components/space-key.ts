import { type KeyDownEvent, Platform } from "react-native";

/**
 * Web only: the space bar runs `action`, as it does on a native check box or radio. react-native-web
 * presses a `Pressable` with Enter, and with space only when its role is "button".
 * `preventDefault` keeps the page from scrolling.
 */
export function spaceKeyHandler(
  action: () => void,
  disabled: boolean,
): ((event: KeyDownEvent) => void) | undefined {
  if (Platform.OS !== "web") {
    return undefined;
  }
  return (event) => {
    const { key } = event.nativeEvent;
    if (key !== " " && key !== "Spacebar") {
      return;
    }
    event.preventDefault();
    if (!disabled) {
      action();
    }
  };
}
