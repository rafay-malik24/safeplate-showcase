# SafePlate Boston: design system (app foundation, Phase 2)

The React port of the approved lab design (the lab, `design-lab/app-ui.*` and `design-lab/ui/kit.*`, and the build
brief are archived on branch `archive/effects-lab`). Picks: palette **A1 Stainless**
(light default, dark as a setting), type **T5 Open Gauge**, icons **I2 Tabler**. Live gallery: **`/dev/ui`** (dev builds
only) shows every component in its states, light and dark.

| Where | What |
|---|---|
| `src/design/appTokens.ts` | A1 → `--ui-*` roles; `vite.config.ts` writes `src/styles/tokens.generated.css` at dev/build start (never edit it) |
| `src/styles/app.css` | non-colour tokens, base, shell (rail, top bar, tab bar, stage, page layers, progress bar) |
| `src/ui/kit.css` | component styles (class names = the lab's `.uk-*`) |
| `src/ui/*` | presentational components, plain props typed by `@safeplate/shared`, no data fetching (`import … from "../../ui"`) |
| `src/app/*` | providers, router, Shell, navigation stack + motion, Screen, zoom, chrome (`import … from "../../app"`) |
| `src/screens/<name>/index.tsx` | one folder per route, default export (placeholders now) |

## Tokens

### Colour roles (A1 Stainless)
Use the `--ui-*` variable (CSS) or the Tailwind name (`bg-ui-surface`, `text-ui-muted`, `border-ui-line-strong`, …).
Colours come only from tokens. `[data-theme="dark"]` works on any element (the `/dev/ui` dark panel nests one).

| Role | Light | Dark | Use |
|---|---|---|---|
| `--ui-bg` | #E8EAE6 | #141618 | page ground |
| `--ui-surface` | #F5F6F4 | #212324 | bars, sheets, raised cards |
| `--ui-surface-2` | #D5D7D3 | #27292B | chips, skeletons, image wells |
| `--ui-text` | #141618 | #E8EAE6 | text + icons |
| `--ui-muted` | #5A5C5D | #909290 | secondary text (≥ 4.5:1 on bg / surface / surface-2) |
| `--ui-line` / `--ui-line-strong` | #C6C8C5 / #757776 | #363839 / #737574 | dividers / control borders (≥ 3:1) |
| `--ui-primary` / `--ui-on-primary` | #FF5F1F / #141618 | #FF7A45 / #141618 | accent FILL only: primary button, tab indicator, badges |
| `--ui-primary-text` | #9A401C | #FF7A45 | accent as text |
| `--ui-primary-ground` / `--ui-on-primary-ground` | #EFC0AA / #141618 | #432A21 / #FF7A45 | large accent areas (banners), never orange walls |
| `--ui-inverse` / `--ui-on-inverse` | ink / ground | ink / ground | selected chips, pills, segmented, toasts |
| `--ui-focus` | #141618 | #FF7A45 | 3 px focus ring (`:focus-visible`), ≥ 3:1 |
| `--ui-pass` `-bg` `-fg` | #027FBB #DAEEFE #2C516B | same | result stickers ONLY (icon / tint / label) |
| `--ui-cond` `-bg` `-fg` | #733D00 #FBE7D8 #733D00 | same | 〃 |
| `--ui-fail` `-bg` `-fg` | #AB5E59 #FFE4E1 #7A3430 | same | 〃 |
| `--ui-progress` | ink | accent | desktop progress bar (accent only where it reads ≥ 3:1 on the top bar) |
| `--ui-tile-1…6` | surface-2 + 16 % hue | + 24 % | PlacePhoto fallback tint per neighborhood |
| `--ui-tint`, `--ui-scrim`, `--ui-dim`, `--ui-shadow-1/2`, `--ui-shimmer` | | | hover wash, sheet scrim, page dim under a push, shadows, skeleton sweep |

The contrast gate (`tests/contrast.spec.ts`) checks every pair in palettes.ts; the app tokens are generated from it.

### Type (T5 Open Gauge, OFL-1.1, self-hosted)
`@fontsource-variable/geologica/shrp.css` (wght + SHRP axes) and `@fontsource-variable/suse-mono/wght.css`.
`--ui-font` / `--ui-font-head` = Geologica, `--ui-font-mono` = SUSE Mono (sticker dates, counts).
- Headings h1–h5: 700, tracking -0.01em, `font-variation-settings: "SHRP" 100` (the lab's kit.css).
- Display (`.uk-display`: big numbers, hero titles): weight 500, tracking -0.035em, leading 1, `"SHRP" 100`.
- Scale [P] (`--ui-fs-*/--ui-lh-*`): xs 12/16 · sm 14/20 · md 16/24 · lg 18/26 · xl 22/28 · 2xl 28/34 · 3xl 36/42;
  on the phone (< 768 px) xl 20/26 · 2xl 24/30 · 3xl 30/36. h1 defaults to 2xl.

### Space, radius, layout
4-pt spacing `--ui-s1…s16` (4 … 64 px). Radius 8 inputs · 12 images/cards · 16 panels · 24 sheets · 999 pills.
Desktop: rail 240 px, top bar 64 px, gutter `clamp(32px, 2.5vw, 64px)` (32 at 1280, 48 at 1920, 64 at 2560), content column
fills the stage up to `--ui-max` 2400 (no empty sides on wide screens; grids gain columns; reading pages keep their own
measure, e.g. About 760 centred), the top bar's edges follow the column, section gap 40, card 280. Every page layer is a
`page` size container: use `@container page (…)` for layouts that depend on the stage width (rail open or collapsed).
On desktop nothing hides in a scroll row a mouse can't reach: chip rows wrap, carousels and the inspection timeline have
scroll buttons. Phone: top 56, tab bar 56 + safe area, gutter 16, section gap 32, card 256. Breakpoint 768 px
(`useIsDesktop()`), the same in CSS.

## Motion (Motion `motion/react` `animate()`, WAAPI-accelerated; transform + opacity only)
From design-lab/app-ui.js `MS` (`src/app/motion.ts`): EASE_IOS `cubic-bezier(0.32,0.72,0,1)`, EASE_OUT `cubic-bezier(0.22,1,0.36,1)`.

| Navigation | Phone | Desktop |
|---|---|---|
| push (any link) | new page X 100 % → 0, old 0 → -30 % under a dim, 380 ms iOS | in opacity 0→1 220 ms ease-out + content rise 10 px 320 ms; out 1→0 120 ms ease-in |
| Back (pop) | the reverse, 380 ms | top fades 120 ms; under 0→0 (25 %)→1 260 ms + rise |
| card photo → detail (ZoomLink) | clip-zoom from the photo rect, 460 ms (18 samples on the iOS curve, counter-scaled inner) | as push |
| Back from a zoom | shrink into the same card, opaque to 85 % then fade, 420 ms; slides if the card is off screen | as pop |
| tab bar / rail / brand | cross-fade: in 0→1 + scale .985→1 180 ms ease-out, out 110 ms ease-in | same |
| Back with nothing under | new page slides in from the left (-30 % → 0), old leaves right | fade |
| redirect (replace) | cross-fade | cross-fade |
| first-visit skeleton reveal | skeleton fades off 180 ms | + content rises 8 px, 320 ms |
| rail collapse | — | rail X 0 ↔ -100 %, content FLIP glide, 320 ms iOS; toggles fade in 220 ms (delay 120) |
| micro | press 150 ms · chip/tab 200 · sheet 280 (`--ui-dur-*`, `--ui-ease`) | |

Reduced motion (OS `prefers-reduced-motion` **or** the in-app switch `usePreferences().setReduceMotion`): navigation is
instant, the skeleton swaps instantly, shimmer is static, the progress bar is a static line, CSS transitions are
stilled (`html[data-rm="1"]`), Motion components get `MotionConfig reducedMotion="always"`.

## Navigation model (src/app/nav/NavStage.tsx)
Each history entry is a page **layer** in `<main>`; pages below stay mounted (hidden + inert), so Back returns to them
as they were (scroll, carousels, open panels). Each page keeps its own scroller (`.sp-scroll`). The rail / top bar /
tab bar are rendered once above the layers (persistent chrome). The active tab is the stack's tab: a pushed page keeps
the tab it was opened from (`aria-current="true"` while deeper, `"page"` on the tab root); re-tapping the active tab
on its root scrolls to the top. A change of only `?query` / `#hash` on the same path updates the page **in place**
(no motion, no new layer): use `setSearchParams(next, { replace: true })` for filters so Back leaves the page.
After each navigation focus moves to the new page's h1 (once it renders, i.e. after the skeleton) and the title is
announced politely; after Back focus returns to the control you left from. Titles: `"<Title> · SafePlate Boston"`.

## APIs for screen builders

```tsx
import { Screen, MobileHeader, BackButton, ZoomLink, useZoomNavigate, useZoomSeed, useNav, usePreferences, useArea } from "../../app";
import { PlaceCard, ResultMark, RiskMeter, Icon, Sheet, useToast, PageSkeleton } from "../../ui";
```

**`<Screen>`** — the root of every screen. Sets the title, wraps content in the `.uk-main` column, ends with the data
credit, shows the first-visit shimmer skeleton and reveals content per MS.reveal / MS.rise.
```tsx
<Screen title={place?.name ?? "Restaurant"} skeleton="detail" loading={q.isPending}>
  <MobileHeader back />          {/* phone only; Back pops or slides in the tab root */}
  <h1>{place.name}</h1> …
</Screen>
```
Props: `title` (default: the route's), `skeleton` = `"feed" | "list" | "map" | "detail" | "record" | "grid" | "form"` or
your own node (default: the route's kind, routes.ts), `loading` (plain `useQuery`: pass `isPending`; or let children
suspend with `useSuspenseQuery`), `bleed` (full width: maps, full-bleed heroes), `credit={false}` (place `<Credit/>`
yourself). Cached data renders at once, so a page you've seen comes back without a skeleton. Exactly one `<h1>` per screen
(visually hidden is fine: `className="sr-only"`); focus lands on it.

**Zoom navigation** — `PlaceCard` / `PlaceRow` already do it. For your own card:
```tsx
<article data-zoom-origin={p.licenseNo}>
  <div data-zoom-photo>{/* photo */}</div>
  <ZoomLink to={`/r/${p.licenseNo}`} name={p.businessName}>{p.businessName}</ZoomLink>
</article>
const zoomTo = useZoomNavigate(); zoomTo(`/r/${id}`, cardElement, { name });   // programmatic (map preview card)
const seed = useZoomSeed(); // { src, srcSet, name } of the tapped photo → show it in your detail hero while loading
```
`PageSkeleton kind="detail"` uses the seed automatically. Zoom runs on the phone only; desktop uses fade + rise.

**Chrome** — `<MobileHeader back? title? location? bell? end? />` (phone header row; scrolls with the page),
`<BackButton fallback="/search" variant="icon|text" />`, `useNav()` → `{ activeTab, atTabRoot, depth, back(fallback), scrollToTop, pending }`,
`useArea()` → the location chip's choice, `useUnreadAlerts()` / `<UnreadAlertsProvider count={n}>` (badge slot: wire it
to `data/hooks.useUnreadCount()`), `usePreferences()` → `{ theme, setTheme("light"|"dark"|"system"), resolvedTheme, reduceMotion, setReduceMotion }`,
`useReduceMotion()`, `useAnnounce()(text)` (polite live region), `useToast()({ text, icon, action, duration })`.

**`<Icon name size filled label />`** — Tabler via a fixed name map; stroke 2 (1.75 at ≤ 20 px); `filled` = the nav
twin; decorative (aria-hidden) unless `label`. Names: lab I2 concepts `pin locate search filter map list bell follow
kitchen utensils calendar clock chart shield info external arrow-right menu close pass conditional fail check plus minus
play pause replay copy store database`; app glyphs `home user chevron-right chevron-left chevron-down chevron-up sliders
settings logout login trend-down trend-up navigate mail lock history eye eye-off sidebar`; extras `arrow-left sort help
offline trash sun moon system`. Filled twins: home map search follow chart user bell. Pass `size` equal to the CSS size.

**`<Sheet open onClose title footer side expandable>`** — modal; phone = bottom sheet, desktop = right panel (420 px).
The app goes inert, focus is trapped and returns to the opener; close by X, scrim, Escape, or dragging the handle down;
the handle is also a button (Expand / Collapse when `expandable`, else Close), so dragging is never required.

### Porting a lab screen (design-lab/ui/*.js)
Copy its CSS mostly as-is: same `--ui-*` tokens, same `.uk-*` classes and `.uk-app.is-mobile / .is-desktop` scopes. Renames:
`.lab-icon` → `.uk-icon`, `.lab-status` → `.uk-status`, `K.app` main → `<Screen>`, `K.mobileHeader` → `<MobileHeader>`,
`K.storeCard` → `PlaceCard` / `PlaceRow`, `K.status` → `ResultMark`, `K.risk` → `RiskMeter`, `D.slot` / `.hd-slot` →
`InspectionSlots` (`.uk-slot`), `D.segmented` → `Segmented`, `O.sheet` → `Sheet`, `O.snackbar` → `useToast`, `K.carousel` →
`Carousel`, `K.chip/pill` → `Chip` / `FilterPill`, `K.skeleton.page(kind)` → `PageSkeleton`, `ctx.go(screen)` → a `<Link>`,
`ctx.href("home")` → `"/"`, the lab's screen `h2` title → your `h1`. App CSS sits in `@layer components`, so Tailwind
utilities override it. Search landmarks need unique names (`<SearchField region="Search results">`; the top bar's is "Site search").

## Components (src/ui) and their states
| Component | States |
|---|---|
| Button (primary / secondary / tertiary · sm md lg · icon · full · link) | hover, focus ring, active press (.98), pressed (aria-pressed), disabled, loading (spinner, aria-busy, label kept) |
| IconButton (plain / surface / outline) | hover, focus, pressed + filled, disabled, badge count, tooltip (pointer only) |
| TextLink | hover underline, focus |
| Chip, FilterPill, ChipRow, ChipGroup, ChipMulti | default, hover, pressed (ink fill + aria-pressed), menu (aria-expanded, chevron), set, count, disabled |
| ResultMark | pass / conditional / fail / closed / other / no inspection · sm md lg; always icon + label + date |
| RiskMeter | chip (sm, md + meter, band word), number, bar (0–100 with band ticks + caption); null = not estimated |
| PlacePhoto | photo · fallback tile (initials + result mark + neighborhood tint) · broken URL → tile |
| PlaceCard, PlaceRow | hover lift / underline, focus ring around the card, follow on/off, slots, sticker on photo, 320 px reflow |
| FollowToggle (overlay / row / text) | off, on (ink fill, filled bookmark), disabled |
| InspectionSlots | links (open that visit), selectable (aria-pressed + accent underline), static, "+N more", empty |
| Skeleton, SkeletonLines / Card / Rows / Tiles / Carousel, PageSkeleton | shimmer in step across blocks; static under reduced motion |
| Sheet | closed, opening, open, dragging, expanded, closing |
| Tabs (ARIA tabs) | selected (accent bar), hover, focus, disabled, count |
| Segmented (radiogroup) | checked (ink fill), hover, focus, disabled; full width on the phone |
| TextField, TextArea, FieldError | default, hover, focus, hint, error (aria-invalid + text), disabled, password Show / Hide |
| SearchField | empty, typed (Clear button), focus ring on the pill, disabled, lg |
| SearchCombobox (src/components) | the Search screen's field and the top bar's: recents when empty, "Search for", places / cuisines / neighborhoods from /establishments/suggest; ARIA 1.2 combobox |
| Toast | in, paused (hover / focus), action, dismiss; polite live region |
| EmptyState, ErrorState | default, compact, with actions; error with Try again (loading) |
| SectionHeader, Carousel | See all link; prev / next (desktop) disabled at the ends, hidden when it fits; empty |

## Tests
`npx playwright test --project=app-desktop --project=app-mobile` (tests/app.spec.ts): every route → h1, no console
errors, axe 0 violations, no sideways scroll (document + page scroller) at 1440 / 390 / 320; tab focus + title + live
announcement; push + Back keeps the page and returns focus; rail collapse remembered; dark before first paint; reduced
motion instant. `APP_ROUTES="/,/search"` filters. tests/wide.app.spec.ts: every main route at 1280 / 1440 / 1680 / 1920 /
2560 (and 390 / 320 on the phone) — no overflow, nothing cut off at the edges, nothing crushed, the column fills the stage
and lines up with the top bar, axe = 0. tests/suggest.app.spec.ts: the search suggestions combobox and the "similar names" note. The fx lab (`fx.spec.ts`) and the contrast gate are unchanged.

## Known gaps
- Phone edge-swipe Back is ported from the lab (pushed screens only); every pushed screen also has a visible Back button.
- (Resolved 2026-12-04) The unread badge is wired to the user's alerts. The location chip opens /area (name pop,
  lab fx 28): "Your location" + every neighborhood from GET /neighborhoods, each measured from its centre; Fenway, the
  default, keeps the demo point near Northeastern.
