# Third-party skills

Copied by hand after reading every file. Not installed with `npx` and no plugin hooks.

| Skill | Source | Commit | License |
| --- | --- | --- | --- |
| `apple-design`, `break-ui`, `prototype`, `learn-taste` | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `2f93ed7` | MIT |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) `.claude/skills/impeccable` (v4.13.16) | `e3f7ad8` | Apache 2.0 |

## What was left out, and why

- **`impeccable` launcher and engine** (`scripts/impeccable`, `impeccable.cmd`, the live-browser JS and
  the engine checksums). The launcher downloads a prebuilt binary on first use, and the plugin runs
  it on every edit through hooks. Without it, the skill follows its own "Launcher unavailable" path
  and reads `PRODUCT.md` and `DESIGN.md` directly. `detect` and `live` only work on web pages, so
  they add little to a React Native app.
- **Emil's `animate-expo`**: already provided by the official Expo plugin as `expo:expo-animation`.
- **Web-only Emil skills** (`animate`, `gestures`, `mobile-native`, `review-animations`,
  `fix-layout-shift`, `interrupt-ui`, and others): written for CSS and the DOM.

## When to use each one

The `/parte` skill calls them in its phases: building (step 4) and verifying (step 5).

| Moment | Skill |
| --- | --- |
| Product and visual context | `/impeccable init` (writes `PRODUCT.md`), `/impeccable document` (writes `DESIGN.md`) |
| Choosing a visual direction | `/prototype` (variants behind a picker on an Expo web route) |
| Building motion, gestures, sheets, haptics | `expo:expo-animation` |
| Interaction principles | `apple-design` |
| Before calling a screen done | `/break-ui` (worst-case data), `/impeccable audit` (uses `reference/audit.native.md`), `/impeccable critique` |
| Final pass | `/impeccable polish`, `harden`, `clarify`, `onboard` |
| End of a session | `/learn-taste` (turns corrections into rules in `DESIGN.md`) |

To update, compare with the upstream commit and copy again by hand.
