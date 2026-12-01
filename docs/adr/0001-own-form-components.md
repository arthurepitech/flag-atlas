# 1. Our own form components instead of the browser's controls

Date: 2026-12-01. Status: accepted.

## Context

The lobby used native `<select>` elements, a `<datalist>` for the AI model and plain
checkboxes. Each browser and each phone draws them its own way: they did not match the paper
and ink design, the dark mode, or the size of the other fields, and a `<datalist>` popup cannot
be styled at all. The game has no framework and one runtime dependency, and the Content Security
Policy allows no inline script and no third party resource.

## Decision

`client/ui/` holds a small set of typed components, written for this game and styled in
`client/styles/ui.css` with the design tokens:

| Component | Pattern (WAI-ARIA Authoring Practices) | Used for |
| --- | --- | --- |
| `ChoiceGroup` | radio group: one tab stop, arrows, Home and End | mode, number of flags, timer, answers shown, language, results filter |
| `Select` | select-only combobox, `aria-activedescendant`, type-ahead | region, AI provider |
| `Combobox` | editable combobox, list autocomplete, free text allowed | AI model |
| `switchHtml` | a real checkbox with `role="switch"` | names on hover, remember the key |
| `bindTabs` | tabs with automatic activation | the opponent picker |
| `setBack` | one back button in the app bar, Escape too | the architecture page, the stats |

Few options become a radio group, always visible; a longer list becomes a select whose list
opens under the field, above it when there is more room there, or as a sheet at the bottom of
a phone screen. The keyboard logic (moves, type-ahead, filtering) is pure, in `keys.ts`, and
unit tested; the browser tests drive each component from the keyboard.

## Consequences

- One look and one size for every control, in light and dark mode, on every browser.
- Keyboard and screen reader behaviour is ours to keep right: it follows the published
  patterns and is covered by `test/ui-keys.test.ts` and `e2e/components.spec.ts`.
- No dependency and nothing inline: placement uses CSS classes and CSSOM properties, which the
  Content Security Policy allows.
- A new setting picks one of these components rather than a native control.
