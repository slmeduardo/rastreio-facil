import { Text, View } from "react-native";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, spacing, type } from "@/theme";
import { LINK_INVALID_MESSAGE, LINK_MALFORMED_MESSAGE, noLinkMessage } from "./link-messages";

type LinkProblemProps = {
  kind: "none" | "malformed" | "invalid";
  /** `process.env.EXPO_OS`, a prop like `HomeContent`'s. */
  platform: string | undefined;
  /** Replaces the text of `kind` (the `429` of the new password, with its wait). */
  message?: string;
};

function textOf(kind: LinkProblemProps["kind"], platform: string | undefined): string {
  switch (kind) {
    case "none":
      return noLinkMessage(platform);
    case "malformed":
      return LINK_MALFORMED_MESSAGE;
    case "invalid":
      return LINK_INVALID_MESSAGE;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/**
 * What a link screen shows when its link cannot be used, with the way out. Sends nothing and does
 * not touch the token store: forgetting the token is the screen's decision. Must be rendered by a
 * root-stack route (`ExitToStart`).
 */
export function LinkProblem({ kind, platform, message }: LinkProblemProps) {
  return (
    <View style={{ gap: spacing.md }}>
      <Text selectable style={[type.body, { color: colors.label }]}>
        {message ?? textOf(kind, platform)}
      </Text>
      <ExitToStart />
    </View>
  );
}
