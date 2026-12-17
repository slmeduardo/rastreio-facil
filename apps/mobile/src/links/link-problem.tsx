import type { LinkTokenPath } from "@rastreio/shared";
import { type Href, Link } from "expo-router";
import { Text, View } from "react-native";
import { ExitToStart } from "@/navigation/exit-to-start";
import { colors, spacing, type } from "@/theme";
import { LINK_INVALID_MESSAGE, LINK_MALFORMED_MESSAGE, noLinkMessage } from "./link-messages";
import type { LinkProblemView } from "./link-view";

/** The way to a new link: one choice, so no prop is silently ignored. */
export type LinkNext = { kind: "request"; href: Href } | { kind: "hint"; text: string } | null;

type LinkProblemProps = {
  /** Its `message` (the `429` text, with its wait) replaces the default text. */
  problem: LinkProblemView;
  /** The native "no link" text of the path. */
  path: LinkTokenPath;
  /** `process.env.EXPO_OS`, a prop like `HomeContent`'s. */
  platform: string | undefined;
  /** The screen decides it: a request route only where it opens, a hint, or nothing. */
  next: LinkNext;
};

function textOf(
  problem: LinkProblemView,
  path: LinkTokenPath,
  platform: string | undefined,
): string {
  switch (problem.kind) {
    case "noLink":
      return noLinkMessage(platform, path);
    case "incomplete":
      return LINK_MALFORMED_MESSAGE;
    case "invalid":
      return problem.message ?? LINK_INVALID_MESSAGE;
    default: {
      const _exhaustive: never = problem;
      return _exhaustive;
    }
  }
}

function NextStep({ next }: { next: LinkNext }) {
  if (next === null) {
    return null;
  }
  switch (next.kind) {
    case "request":
      return (
        // `replace`: the broken link leaves the stack (plan 0016, Em aberto 5). `withAnchor`: the
        // anchor of the target's group goes below it; without it, the anchor only applies when the
        // URL is opened directly.
        <Link href={next.href} replace withAnchor style={[type.body, { color: colors.tint }]}>
          <Text>Pedir um novo link</Text>
        </Link>
      );
    case "hint":
      return (
        <Text selectable style={[type.body, { color: colors.label }]}>
          {next.text}
        </Text>
      );
    default: {
      const _exhaustive: never = next;
      return _exhaustive;
    }
  }
}

/**
 * What a link screen shows when its link cannot be used, with the way out. Sends nothing and does
 * not touch the token store: forgetting the token is the screen's decision. Must be rendered by a
 * root-stack route (`ExitToStart`).
 */
export function LinkProblem({ problem, path, platform, next }: LinkProblemProps) {
  return (
    <View style={{ gap: spacing.md }}>
      <Text selectable style={[type.body, { color: colors.label }]}>
        {textOf(problem, path, platform)}
      </Text>
      <NextStep next={next} />
      <ExitToStart />
    </View>
  );
}
