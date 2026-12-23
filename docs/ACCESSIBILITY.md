# SafePlate Boston: Accessibility (WCAG 2.2 Level AA)

Target: WCAG 2.2 AA on every screen, desktop and mobile, starting with the Phase 1 Style Lab.
Automated gate: axe-core (Playwright + @axe-core/playwright) on every route at 1440×900 and
390×844 with **zero violations** before each phase's commit (`npm run test:a11y`).

## How each relevant success criterion is met
| SC | Requirement | How SafePlate meets it |
|---|---|---|
| 1.1.1 Non-text Content | Alt text | Meaningful SVGs get `role="img"` + `aria-label`; decorative art `aria-hidden`/`alt=""`. Risk gauge and charts have text alternatives with the actual numbers. |
| 1.3.1 Info and Relationships | Semantics | header/nav/main/footer landmarks, one h1 per page, ordered headings, real lists/tables, labelled form fields. ARIA only where native HTML can't. |
| 1.3.2 Meaningful Sequence | DOM order = visual order | Layout via grid/flex without reordering content that changes meaning. |
| 1.3.4 Orientation | Not locked | No orientation lock in CSS or manifest. |
| 1.3.5 Identify Input Purpose | autocomplete | `name`, `email`, `current-password`, `new-password` on auth forms. |
| 1.4.1 Use of Color | Not color alone | Status = icon + text label (Pass / Conditional / Fail) everywhere, including map markers (shape + glyph). |
| 1.4.3 Contrast (Minimum) | 4.5:1 text, 3:1 large | Every palette's text/background pairs computed and shown on the palette card (Style Lab). |
| 1.4.4 Resize Text | 200% zoom | rem-based type; no fixed-height text containers. |
| 1.4.10 Reflow | 320 px, no 2-D scroll | Mobile-first layouts; only the map may pan in two dimensions. |
| 1.4.11 Non-text Contrast | 3:1 UI | Borders of inputs, focus rings, chart lines, markers, gauge arcs ≥ 3:1 against neighbors. |
| 1.4.12 Text Spacing | Overrides | No clipped text when line/letter/word spacing is increased (no fixed heights on text). |
| 1.4.13 Content on Hover/Focus | Dismissible | Tooltips (if any) are hoverable, dismissible with Esc, persistent. |
| 2.1.1 Keyboard / 2.1.2 No Trap | Keyboard only | Native buttons/links; map markers focusable; bottom sheet and dialogs trap only while open and release on Esc. |
| 2.2.2 Pause, Stop, Hide | > 5 s motion | No auto-playing motion longer than 5 s; any marquee/loop gets a pause control. |
| 2.3.1 Three Flashes | No flashing | No flashing content. |
| 2.3.3 Animation from Interactions (AAA, followed anyway) | Reduced motion | `prefers-reduced-motion`: reveals become instant/fade, springs off. |
| 2.4.1 Bypass Blocks | Skip link | "Skip to content" link first in tab order on every page. |
| 2.4.2 Page Titled | Unique titles | Each route sets `document.title`; preview iframes have unique `title`s. |
| 2.4.3 Focus Order | Logical | DOM order; focus moves to main h1 after SPA navigation. |
| 2.4.4 Link Purpose | Clear names | Descriptive link/button text; icon buttons have accessible names. |
| 2.4.6 Headings and Labels | Descriptive | Section headings describe content. |
| 2.4.7 Focus Visible | Visible ring | 3 px outline with ≥ 3:1 contrast on all themes (`:focus-visible`). |
| 2.4.11 Focus Not Obscured (Minimum) | Not hidden | `scroll-padding` top/bottom equal to sticky header / tab bar / sheet height. |
| 2.5.3 Label in Name | Visible label in name | Accessible names start with the visible text. |
| 2.5.7 Dragging Movements | Single-pointer alternative | Bottom sheet has Expand/Collapse buttons; map has zoom buttons and the list equivalent. |
| 2.5.8 Target Size (Minimum) | ≥ 24×24 | All targets ≥ 44×44 CSS px. |
| 3.1.1 Language of Page | lang | `<html lang="en">`. |
| 3.2.3/3.2.4 Consistent Navigation/Identification | Consistency | Same nav and icons across pages. |
| 3.3.1/3.3.3 Error Identification/Suggestion | Text errors | Errors in text, linked by `aria-describedby`, focus moves to first error. |
| 3.3.7 Redundant Entry / 3.3.8 Accessible Authentication | No puzzles | Paste + password managers allowed; no CAPTCHA puzzles. |
| 4.1.2 Name, Role, Value | Correct semantics | Native controls; toggles use `aria-pressed`; tabs use the ARIA tabs pattern. |
| 4.1.3 Status Messages | Live regions | "Followed" confirmations, alert badges, result counts, loading states via `aria-live="polite"`. |

## Map (Leaflet)
Leaflet is weak with screen readers, so the list view is a full equivalent: every map result is
in the list with the same information (name, distance, latest result + date, risk score). The map
region has `aria-label`, markers are keyboard-focusable with names ("Name, Pass, 0.3 mi"), and the
map is never the only way to do anything.

## Motion and smooth scroll

## Style Lab specifics (Phase 1)
- The viewer is a tool for choosing a design; each preview iframe has a unique `title`
  ("Navigation variant A, desktop preview"). Iframes are scaled with CSS transforms; the Expand
  button opens the preview at full size for real keyboard testing.
- Tabs follow the ARIA tabs pattern (arrow keys, Home/End). Choose buttons use `aria-pressed`.
- The picks drawer announces changes ("Navigation set to A") through a live region.

## Known gaps
- Scaled-down iframes in the Style Lab are visually small at desktop widths; Expand is the
  accessible way to evaluate a variant. (Style Lab is a design tool, removed in Phase 2.)
- Leaflet's own controls are only partly screen-reader friendly; mitigated by the list equivalent.
- Map markers can overlap when places are close (axe target-size). Covered by WCAG 2.5.8's
  "equivalent" exception: every marker's action is available from a 44 px list row on the same
  page. tests/a11y.spec.ts filters only target-size nodes on .leaflet-marker-icon. Phase 5 may
  add clustering.

## Status
- Phase 1 (2026-11-26): axe 0 violations on the viewer (6 tabs × light/dark) and all 15 previews
  (default + reduced-motion palette rotation) at 1440×900 and 390×844: 84/84 checks. Smoke tests:
  no console errors, no sideways scrolling at 1440, 390, and 320 px (34/34).

## Manual checklist (Rafay runs these; automation misses them)
- [ ] Keyboard-only walkthrough of every route: Tab/Shift+Tab order, Enter/Space on all controls,
      Esc closes sheets/dialogs, no traps, focus ring always visible and never under sticky UI.
- [ ] Skip link works and lands on main content.
- [ ] VoiceOver on iPhone (Safari): rotor headings/landmarks, list equivalent of the map, bottom
      sheet buttons, follow toggle announcement, alerts badge announcement.
- [ ] VoiceOver on Mac (Safari): same flows; route change announcements.
- [ ] 200% browser zoom and 320 px width: no lost content or sideways scrolling (except the map).
- [ ] Text-spacing bookmarklet (line 1.5, paragraph 2, letter 0.12, word 0.16): nothing clipped.
- [ ] macOS/iOS "Reduce Motion" on: no smooth scroll, no parallax, reveals instant or fade only.
- [ ] Windows High Contrast / forced colors: status labels and focus still visible.
- [ ] Color-blindness simulation (Chrome DevTools: protanopia, deuteranopia, tritanopia):
      pass/conditional/fail still distinguishable by icon + label.
