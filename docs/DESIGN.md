# Design

One visual system for the site, the playground and the editor. The tokens live in
`packages/theme` (`@mascotte/theme`); every app imports them instead of defining its own colors and
fonts.

## The idea: a model sheet

Character animators draw a model sheet: the character turned front, three-quarter, side and back,
sketched in non-photo blue pencil, inked over, with notes in red pencil. Mascotte's characters are
real 3D, so it can show a live model sheet that a 2D animation tool cannot. Every surface borrows
from that sheet:

- cool white cel paper for the page, plain white for the sheets work happens on;
- blue pencil for everything that guides: grids, construction lines, guides, selection, focus;
- graphite ink for type and for the outlines of things you can press, as thick and round as the
  mascots' own outlines;
- red pencil for keys and for the one primary action on a screen, nothing else.

The mascots bring the color. The interface stays paper, ink and pencil around them.

## Color

| Token | Light | Dark (lightbox) | Use |
| --- | --- | --- | --- |
| `--paper` | `#f6f8fb` | `#1b1e24` | page and app background |
| `--sheet` | `#ffffff` | `#23272f` | panels, stages, code, inputs |
| `--ink` | `#26211e` | `#eceff4` | text, control outlines |
| `--graphite` | `#6b6560` | `#9aa3b2` | secondary text, icons at rest, field borders at rest |
| `--rule` | `#dde3ea` | `#343a45` | dividers, panel edges (never the only edge of a control) |
| `--pencil` | `#a9d6ef` | `#3b5a70` | grids, construction lines (decoration only) |
| `--blue` | `#2d7fb8` | `#7cc4ec` | selection, focus ring, links, guides that carry meaning |
| `--blue-wash` | `#e6f2fa` | `#253949` | selected row, hovered row |
| `--red` | `#d63c31` | `#ff6b5e` | keyframes, the primary action, recording, destructive confirm |
| `--marker` | `#ffd84d` | `#ffd84d` | rare highlight: the current item in a list of mascots, a search hit |

Dark mode follows `prefers-color-scheme` in the editor and the playground, which opt in with
`<html data-scheme="auto">`; a page without that attribute (the site) stays light.
Text on `--red` is white in light and `--paper` in dark (white on the dark `--red` fails
contrast). `--pencil` never carries meaning on its own (it fails contrast on
purpose); anything a person must see uses `--blue`.

## Type

One family, [Recursive](https://www.recursive.design/), self-hosted through
`@fontsource-variable/recursive` (the full axes file), in three voices:

- **Lettering** (`--font-lettering`): Recursive Sans with `"CASL" 1`, weight 800, letter spacing
  -0.02em. Titles only, such as the site's headings, the playground's wordmark and example title, the
editor's empty-state title. It reads like a
  hand-lettered sheet title.
- **Text** (`--font-text`): Recursive Sans Linear (`"CASL" 0`), weights 400 and 600. Everything
  else: body, labels, menus, buttons.
- **Code** (`--font-code`): Recursive Mono Linear (`"MONO" 1`). Code, document paths and numeric
  fields only, never as decoration for small labels.

Scale (major third from 16 px): 12.8, 16, 20, 25, 31.25, 39, 48.8, 61; the site's hero title is
`clamp(3rem, 8vw, 5.5rem)`. Dense tools (editor, playground side panels) use 13 px text with 11.5
and 15 px steps. Body line height 1.55, headings 1.1. Lines stay under 70 characters in prose.

Headings and button labels are sentence case, weight 600, no tracking; field labels are weight
400. No all-caps eyebrows, no middle-dot meta
strings, no arrows appended to links.

## Shape and depth

- Stages (where a mascot plays): 2.5 px `--ink` outline, radius 20 px, `--sheet` or the mascot's
  own background, a faint `--pencil` grid around it in the tools.
- Controls (buttons, segmented controls, chips): 2 px outline, radius 10 px (chips fully round).
  The primary button is filled `--red` with an `--ink` outline; secondary buttons are `--sheet` with
  an `--ink` outline; quiet buttons (toolbars) have no outline until hovered.
- Panels in the tools are flat: `--sheet` on `--paper`, separated by 1 px `--rule`, no shadows.
- Only floating things (menus, popovers, tooltips) cast a shadow:
  `0 12px 32px rgb(38 33 30 / 0.16)` with a 1 px `--rule` edge.
- Focus: 2 px `--blue` ring, 2 px offset, on every focusable element (inside a segmented control
  the offset is 0, so the neighbouring segment does not cover the ring; tabs and tree rows, which
  sit edge to edge, draw it inset). A pressed segment is filled with `--ink`, its text `--sheet`, so
  blue always means focus or selection, never "on".

## Motion

The mascots are the motion. The interface adds none on its own: no entrance animations, no hover
lifts. Motion only answers an action (a menu opening, a panel expanding) and lasts 120 to 180 ms.
`prefers-reduced-motion` stops the site's mascots from playing until pressed.

## Layout

**Site.** Left aligned on a 1120 px column.

```
Mascotte                                   Editor  Playground  Docs  GitHub
Characters for your page that turn,
look at you and react when poked.
[Open the editor]  [Embed a mascot]

┌ model sheet ────────────────────────────────────────────────────────────┐
│ front        three-quarter        side          back                    │
│ live Pip four times on blue construction circles and a center line,     │
│ red-pencil notes beside them: "drag to turn", "follows your pointer"   │
└─────────────────────────────────────────────────────────────────────────┘
The cast: Pip, Gloop, Miso as sheet entries (stage, name, a line, paint chips)
Embed: prose and code on the left, the live result on the right
Player API and document format: docs with a sticky contents column
Footer: editor, playground, GitHub, license
```

**Playground.** Three columns on a full-height page: the list of mascots and scenes on the left,
the stage on a `--pencil` grid in the middle with its toolbar above, controls on the right in
sections with sentence-case headings. Below 900 px the controls move under the stage and the list becomes a select.

**Editor.** A tool, dense and quiet: menu bar, scene tree on the left, viewport in the middle on a
`--pencil` grid with blue-pencil guides, inspector on the right, timeline and other tabs at the
bottom. Keys on the timeline are `--red` diamonds, the playhead is `--blue`, selection everywhere
is `--blue-wash` with a `--blue` edge. The viewport overlay and gizmo keep fixed axis colours
(x red `#d63c31`, y green `#3a9a5b`, z blue `#2d7fb8`) whatever the scheme, because they draw over the
document's own background.

## Writing

Name things by what a person does, in plain words and sentence case. A button says what happens
("Open the editor", "Export frames"); an empty panel says what to do next; an error says what went
wrong and how to fix it.
