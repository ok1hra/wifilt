# DESIGN.md: how WIFILT pages look and why

Read this before you create or change a page, and run `tools/design-check.sh`
after it. The values live in one place, [`data/ui.css`](data/ui.css); this file
says what they are for.

## The system: IBM Carbon, productive, dark (Gray 100)

WIFILT is an instrument panel: an operator watches a waterfall, reads digits and
presses a few controls, for hours, often in a dark room, on a PC and on a phone.
The pages are plain HTML and CSS served from a 4 MB ESP32, with no build step
and no framework.

| System | Fits | Does not fit | Taken from it |
|---|---|---|---|
| **Carbon** | dense data, tables, small type, a 2/4 px spacing scale, dark theme, tokens that are plain CSS custom properties | nothing for a phone beyond its small breakpoint | spacing, type sizes, control heights, colour layers, breakpoints |
| Material 3 | one pane on a phone, two on a wide screen | large controls and wide gaps, a page would show half as much | navigation collapses to a menu on a phone, panes stack |
| Fluent 2 | close to Carbon | made for Microsoft 365 apps | touch target 44 px |
| Apple HIG | best for native iOS | no web values | respect safe areas, think in compact and regular width |

Carbon's own components and fonts are not loaded: the flash has no room for them.

## Tokens

**Never write a raw colour, type size, radius, shadow or breakpoint in a page.**
`tools/design-lint.js` finds them.

### Colour

| Role | Token | Use |
|---|---|---|
| Surfaces | `--sunken` `--bg` `--panel` `--panel2` `--hover` | field or log, page, card, bar inside a card, hover. One step lighter is one step closer |
| Lines | `--line` `--line2` | separates, outlines a control |
| Text | `--text` `--muted` `--dim` | value, label, hint |
| Accent | `--accent` | selected, focused, link |
| Green | `--green` | on, working, done |
| Amber | `--amber` | differs from what it should be, needs attention |
| **Red** | `--red` | **transmitting**, error, destructive. Nothing decorative is ever red |
| Blue | `--blue` | the other station, a second trace |

Each colour has a family: `--x` for text and outline, `--x-solid` for a fill (text
on it is `--on-solid`), `--x-bg` for a tint, `--x-line` for the edge of the tint.
Text on a bright `--accent`, `--green` or `--amber` is `--on-accent`.
Contrast is 4.5:1, or 3:1 from 24 px. Colour never carries a meaning alone: there
is a word or a shape with it.

### Type

`--font-sans` for text, `--font-mono` for what is read digit by digit
(frequencies, reports, decoded text, times).
Sizes: `--fs-xs` 11 label, `--fs-sm` 12 secondary, `--fs-md` 14 body,
`--fs-lg` 16 field and reading, `--fs-xl` 20 heading, `--fs-2xl` 28 main number.
Nothing is smaller than 11 px.

### Space

`--s1` 2, `--s2` 4, `--s3` 8, `--s4` 12, `--s5` 16, `--s6` 24, `--s7` 32,
`--s8` 40, `--s9` 48.
Inside a control `--s2`/`--s3`; between controls `--s3`; inside a card `--s3` on
DATA pages, `--s5` elsewhere; between cards `--s3`; page margin `--s3` on a
phone, `--s5` on a desktop. What belongs together is closer than what does not.

### Shape

`--r-sm` 4 control, `--r-md` 8 panel, `--r-lg` 12 dialog, `--r-full` pill.
A pill is a filter or a state, a rectangle is an action.
Shadows only for what floats: `--shadow-1` sticky bar, `-2` menu and palette,
`-3` dialog.

### Controls

`--ctl` is 32 px with a mouse, 44 px on touch; `--ctl-dense` is 24 and 36 px, for
many equal controls in a grid. It switches on `pointer: coarse`, not on width: a
tablet is wide and still touched.

## Widths

| | Query | Layout |
|---|---|---|
| phone | `max-width: 671px` | one column, navigation in the menu, the main control without scrolling |
| tablet | `max-width: 1055px` | one column or two equal ones, menus hang across the whole bar |
| desktop | from 1056 px | full layout |
| wide | `min-width: 1312px` | the content stops growing, the log uses the width |

What is **inside** a section of a DATA page answers to the width of its pane, not
of the window: `@container pane (max-width: 671px)`. A 400 px column on a desktop
then looks like the page on a phone.

`var()` does not work in `@media`, so these numbers are typed. No others.

## The layouts

**DATA pages: the pult** (`data/pult.js`, its CSS at the end of `data.css`).
Desktop: waterfall across the top, up to three columns of blocks under it, and
only the blocks scroll. A block is taken by its header or tab and dropped in
another column, over or under a block, or on a header as a tab; Alt+Shift+arrows
do it from the keyboard, *Reset layout* in the footer undoes it. The browser
remembers it per page. Tablet: one column. Phone: navigation at the bottom, one
view under the waterfall, page and mode in one menu.

A page needs `data-pult` and `data-pult-nav` on `<main>`; the head of `pult.js`
has the syntax. A new section goes into both. To bring a section on screen for
the operator call `Pult.reveal(el)`; to say something is new there,
`Pult.notice(name)`, which never switches what they are looking at.

**The log.** Desktop: the journal, under it the status bar and one entry row, with
no line between them. The status bar says who the station is, and nothing repeats
it; the arrow in front of Call shows the direction. Only Exch has a label, beside
the field and not bold; the journal header names the reports. Fields have no
outline: the fill shows the field, green the focus. Tools have no frame. Phone: entry at
the top, where the keyboard cannot cover it, the newest QSO right under it, four
buttons at the thumb, everything else behind "⋯" (`.more-bar`, which copies the
state of the real buttons and puts a dot on "⋯" when one needs attention).

Tests: `tools/pult-smoke.js`, `tools/log-layout-smoke.js`.

## Rules that broke before

- The page never scrolls sideways. A table that must be wider gets its own
  scrolling box.
- In a settings row the explanation goes **under** the field. Beside it, the
  explanation takes the width and the field shrinks to 20 px.
- A flex or grid child that holds text or an input needs `min-width: 0`.
- A menu is placed inside the window, not under its button.
- `:where()` in `ui.css` has no specificity: a class of a page always wins.
- `--x: var(--x)` is not "inherit", it makes the token invalid.
- `.site-topbar` must not get a `z-index`: dialogs hang in it.

## Exceptions

| Where | Why |
|---|---|
| PA palette in `log.css` (`raw-begin`) | copies the amplifier console; one colour means the same in both |
| colours drawn into a canvas (waterfalls, scopes, maps) | they are data, a colour scale |
| mode tints in the DX cluster table | tell ten modes apart |
| Activity grid of WSPR (`data-dense`) | a picture of a day first, a control second |

A new exception: `/* raw: why */` on the line, or `data-dense` on the element, and
a row in this table.

## Workflow

1. **Design.** Which page, which state, what is the one thing the operator must
   see first. If two layouts are equally good, make both and let the user choose
   from pictures.
2. **Develop** with the tokens. Keep every function, `id` and `data-` attribute:
   scripts and tests hold on to them.
3. **Render and check.** `tools/design-check.sh <page>` starts the real server with
   a simulated radio in an isolated network (nothing is transmitted), opens the
   page on phone 390, tablet 820 and desktop 1440 px, in its base state, with
   menus open and with all sections unfolded, takes pictures and measures them.
4. **Look at the pictures** in `build/design-check/`. The measurement does not see
   a bad hierarchy, uneven gaps or an ugly wrap.
5. **Fix and repeat** until there are no errors and the pictures are right.
6. Run the page's own tests in `tools/`.

| Finding | Meaning | Usual fix |
|---|---|---|
| `page-overflow`, `off-screen` | wider than the window | `min-width: 0`, wrap, one column |
| `cut-off` | a control ends behind the edge of its box | wrap the row |
| `crushed-field` | a field under 40 px | explanation under it |
| `overlap` | one control takes the other's click | gap, or wrap |
| `script`, `render` | an exception, or the page did not appear | read the message |
| `contrast`, `tiny-type`, `touch-size`, `clipped-label` | hard to read or to hit | the right token |

Options: `--views phone,tablet,desktop,small,land,wide`, `--out DIR`, `--strict`
(warnings fail too), `--baseline report.json` (only what is new),
`--tokens other.css` (samples in another palette, without touching the source),
`--try DIR` (samples of a layout: each file in DIR is added to the end of the file
of that name in `data/`, in the copy the check serves).
