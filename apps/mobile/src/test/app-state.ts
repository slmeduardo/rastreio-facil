import { AppState, type AppStateStatus } from "react-native";

// The jest preset mocks `AppState.addEventListener` (each call returns `{ remove: jest.fn() }`), and
// the project has no `clearMocks`: the calls of earlier tests would still count.

export type CapturedAppState = {
  /** Calls every "change" listener added since the capture and not removed, like the platform. */
  emit(state: AppStateStatus): void;
  /** The `remove` of each "change" subscription added since the capture, in order. */
  removes(): jest.MockedFunction<() => void>[];
};

/** Call before rendering: forgets the earlier calls and hears the ones made from now on. */
export function captureAppState(): CapturedAppState {
  const addEventListener = jest.mocked(AppState.addEventListener);
  addEventListener.mockClear();

  function subscriptions() {
    return addEventListener.mock.calls.flatMap(([type, listener], index) => {
      const result = addEventListener.mock.results[index];
      if (type !== "change" || result?.type !== "return") {
        return [];
      }
      return [{ listener, remove: jest.mocked(result.value.remove) }];
    });
  }

  return {
    emit(state) {
      for (const { listener, remove } of subscriptions()) {
        if (remove.mock.calls.length === 0) {
          listener(state);
        }
      }
    },
    removes: () => subscriptions().map(({ remove }) => remove),
  };
}
