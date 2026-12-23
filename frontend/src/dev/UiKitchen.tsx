/**
 * /dev/ui (dev builds only): every UI kit component in its states, in a light and a dark panel, with typed
 * inline sample objects (never the roster: names here are obviously samples). Hover / focus / press are live;
 * disabled, loading, pressed, error and empty are shown statically.
 */
import { useState, type ReactNode } from "react";
import type { EstablishmentSummary, NearbyEstablishment, ResultCategory } from "@safeplate/shared";
import { MobileHeader, Screen, usePreferences, type ThemePref } from "../app";
import {
  Button, Carousel, Chip, ChipGroup, EmptyState, ErrorState, FilterPill, Icon, ICON_NAMES, IconButton, InspectionSlots, mediaSrc,
  PageSkeleton, PlaceCard, PlacePhoto, PlaceRow, ResultMark, RiskMeter, SearchField, Segmented, SectionHeader, Sheet,
  Skeleton, SkeletonCard, SkeletonLines, SkeletonRows, Tabs, TextArea, TextField, useToast, hasFilled, type SlotItem,
} from "../ui";

const latest = (category: ResultCategory, date: string) => ({ code: category.toUpperCase(), label: category === "conditional" ? "Conditional pass" : category[0]!.toUpperCase() + category.slice(1), category, date });
const sample = (n: number, name: string, hood: string, cat: ResultCategory | null, date: string, risk: number | null, dist: number): NearbyEstablishment => ({
  licenseNo: `SAMPLE-${n}`, businessName: name, dbaName: null, address: `${n} Sample Street`, zip: "02115", neighborhood: hood,
  latitude: 42.3398, longitude: -71.0892, chainId: null, latestResult: cat ? latest(cat, date) : null, riskScore: risk, distanceM: dist,
});
const PLACES: NearbyEstablishment[] = [
  sample(101, "Sample Noodle House", "Fenway", "pass", "2026-10-27", 12, 420),
  sample(102, "Sample Corner Bakery", "Back Bay", "conditional", "2026-09-30", 46, 980),
  sample(103, "Sample Taqueria", "Mission Hill", "fail", "2026-10-14", 81, 1450),
  sample(104, "Sample Tea Room", "South End", null, "2026-10-01", null, 2100),
];
const PHOTOS = [mediaSrc("pho-overhead"), mediaSrc("croissants-baking-sheet"), mediaSrc("tacos-beef-cilantro"), null];
const SLOTS: SlotItem[] = [
  { date: "2026-10-27", category: "pass", href: "/r/SAMPLE-101?visit=2026-10-27" },
  { date: "2026-04-02", category: "conditional", href: "/r/SAMPLE-101?visit=2026-04-02" },
  { date: "2025-11-18", category: "fail", href: "/r/SAMPLE-101?visit=2025-11-18" },
  { date: "2025-06-09", category: "pass" },
];
const SUMMARY: EstablishmentSummary = PLACES[0]!;

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h3 className="mb-3 text-lg">{title}</h3>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </section>
  );
}
const Note = ({ children }: { children: ReactNode }) => <p className="w-full text-sm text-ui-muted">{children}</p>;

function Gallery({ theme }: { theme: "light" | "dark" }) {
  const toast = useToast();
  const [follow, setFollow] = useState<Record<string, boolean>>({ "SAMPLE-102": true });
  const [chip, setChip] = useState<string | null>("pass");
  const [seg, setSeg] = useState("90");
  const [visit, setVisit] = useState<string | null>("2026-10-27");
  const [sheet, setSheet] = useState<null | "auto" | "bottom">(null);
  const [retrying, setRetrying] = useState(false);
  const [q, setQ] = useState("dumplings");
  const t = theme === "light" ? "light" : "dark";
  return (
    <div>
      <Block title="Icon (Tabler, I2 names)">
        <Note>Stroke 2, or 1.75 at 20 px and under. Filled twins for the active tab: {ICON_NAMES.filter(hasFilled).join(", ")}.</Note>
        <ul className="grid w-full grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2" aria-label={`Icon names, ${t}`}>
          {ICON_NAMES.map((n) => (
            <li key={n} className="flex items-center gap-2 rounded-ui-md bg-ui-surface px-2 py-2 text-xs">
              <Icon name={n} size={24} />{hasFilled(n) ? <Icon name={n} size={24} filled /> : null}<span className="truncate">{n}</span>
            </li>
          ))}
        </ul>
      </Block>

      <Block title="Button">
        <Button variant="primary" icon="follow">Follow</Button>
        <Button>Secondary</Button>
        <Button variant="tertiary">Tertiary</Button>
        <Button variant="primary" size="lg" iconEnd="arrow-right">Large</Button>
        <Button size="sm" icon="sliders">Small</Button>
        <Button pressed icon="check">Pressed</Button>
        <Button variant="primary" loading>Saving</Button>
        <Button disabled>Disabled</Button>
        <Button variant="primary" disabled>Disabled primary</Button>
        <Button to="/search" icon="search">Link button</Button>
      </Block>

      <Block title="IconButton">
        <IconButton icon="bell" label="Alerts" />
        <IconButton icon="bell" label="Alerts" variant="outline" badge={3} badgeLabel="new alerts" />
        <IconButton icon="follow" label="Follow" variant="surface" />
        <IconButton icon="follow" label="Followed" pressed filled />
        <IconButton icon="sidebar" label="Collapse sidebar" tooltip />
        <IconButton icon="close" label="Close (disabled)" disabled />
      </Block>

      <Block title="Chip and FilterPill">
        <Chip>Default</Chip>
        <Chip pressed>Pressed</Chip>
        <Chip icon="pass" count={128}>With count</Chip>
        <Chip disabled>Disabled</Chip>
        <FilterPill>Last 90 days</FilterPill>
        <FilterPill pressed icon="pass">Pressed</FilterPill>
        <FilterPill menu expanded={false}>Cuisine</FilterPill>
        <FilterPill menu expanded set>Sort: Newest</FilterPill>
        <FilterPill disabled>Disabled</FilterPill>
        <div className="w-full">
          <ChipGroup label={`Result, ${t}`} value={chip} onChange={setChip} allowNone
            options={[{ id: "pass", label: "Passed", icon: "pass" }, { id: "conditional", label: "Conditional", icon: "conditional" }, { id: "fail", label: "Failed", icon: "fail" }]} />
        </div>
      </Block>

      <Block title="ResultMark (icon + label + date)">
        {(["pass", "conditional", "fail", "closed", "other"] as const).map((c) => <ResultMark key={c} category={c} date="2026-10-27" />)}
        <ResultMark latest={null} />
        <ResultMark category="pass" date="2026-10-27" size="sm" />
        <ResultMark category="fail" date="2026-10-14" size="lg" />
      </Block>

      <Block title="RiskMeter (SafePlate's estimate, 0–100, lower is better)">
        <RiskMeter score={12} />
        <RiskMeter score={46} band />
        <RiskMeter score={81} size="md" band />
        <RiskMeter score={null} />
        <RiskMeter score={18} variant="number" />
        <div className="grid w-full gap-6 sm:grid-cols-3">
          <RiskMeter score={12} variant="bar" />
          <RiskMeter score={58} variant="bar" />
          <RiskMeter score={null} variant="bar" />
        </div>
      </Block>

      <Block title="PlacePhoto (optional src; designed fallback tile)">
        {PLACES.map((p, i) => (
          <span key={p.licenseNo} className="relative block aspect-[3/2] w-40 overflow-hidden rounded-ui-md bg-ui-surface-2">
            <PlacePhoto name={p.businessName} src={PHOTOS[i]?.src} srcSet={PHOTOS[i]?.srcSet} sizes="160px" neighborhood={p.neighborhood} result={p.latestResult?.category} />
          </span>
        ))}
        <span className="relative block aspect-[3/2] w-40 overflow-hidden rounded-ui-md bg-ui-surface-2">
          <PlacePhoto name="Broken Image Sample" src="/media/does-not-exist.webp" neighborhood="Roxbury" result="pass" />
        </span>
        <Note>The last tile had a broken URL: it falls back to the tile, never a broken image.</Note>
      </Block>

      <Block title="PlaceCard (tile) with inspection slots">
        <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-4 gap-y-6">
          {PLACES.map((p, i) => (
            <PlaceCard key={p.licenseNo} place={p} level={4} photo={PHOTOS[i]} cuisine={["Noodles", "Bakery", "Mexican", "Tea"][i]}
              inspections={i < 3 ? SLOTS.map((s) => ({ ...s, href: typeof s.href === "string" ? s.href.replace("101", String(101 + i)) : undefined })) : []} inspectionTotal={i === 0 ? 7 : undefined}
              following={!!follow[p.licenseNo]} onFollowChange={(v) => setFollow((f) => ({ ...f, [p.licenseNo]: v }))} />
          ))}
        </div>
      </Block>

      <Block title="PlaceRow">
        <ul className="uk-list w-full">
          {PLACES.slice(0, 3).map((p, i) => (
            <li key={p.licenseNo}>
              <PlaceRow place={p} level={4} photo={PHOTOS[i]} cuisine={["Noodles", "Bakery", "Mexican"][i]} following={!!follow[p.licenseNo]}
                onFollowChange={(v) => setFollow((f) => ({ ...f, [p.licenseNo]: v }))} />
            </li>
          ))}
        </ul>
      </Block>

      <Block title="InspectionSlots">
        <div className="grid w-full max-w-md gap-4">
          <InspectionSlots items={SLOTS} name="Sample Noodle House" total={7} moreHref="/r/SAMPLE-101" />
          <InspectionSlots items={SLOTS} name="Sample Noodle House (selectable)" selected={visit} onSelect={setVisit} />
          <InspectionSlots items={SLOTS.slice(0, 2).map(({ date, category }) => ({ date, category }))} name="Sample Corner Bakery" />
          <InspectionSlots items={[]} name="Sample Tea Room" />
        </div>
      </Block>

      <Block title="Skeleton (shimmer; static with reduced motion)">
        <Skeleton w={160} h={22} r={6} />
        <div className="w-60"><SkeletonLines n={3} /></div>
        <div className="w-60"><SkeletonCard slots /></div>
        <div className="w-full max-w-md"><SkeletonRows n={2} /></div>
        <div className="relative h-80 w-full overflow-hidden rounded-ui-lg border border-ui-line"><PageSkeleton kind="list" /></div>
      </Block>

      <Block title="Sheet (bottom on the phone, side panel on desktop)">
        <Button icon="sliders" onClick={() => setSheet("auto")}>Open sheet</Button>
        <Button onClick={() => setSheet("bottom")}>Expandable sheet</Button>
        <Note>Drag the handle (phone), or use the handle button, Close, the scrim or Escape. Focus is trapped and returns here.</Note>
        <Sheet open={sheet !== null} onClose={() => setSheet(null)} title="Filters" side={sheet === "bottom" ? "bottom" : "auto"} expandable={sheet === "bottom"}
          footer={<><Button variant="tertiary" onClick={() => setSheet(null)}>Clear</Button><Button variant="primary" onClick={() => setSheet(null)}>Show 24 places</Button></>}>
          <div className="grid gap-4">
            <Segmented label="Inspected in the last" value={seg} onChange={setSeg} options={[{ id: "30", label: "30 days" }, { id: "90", label: "90 days" }, { id: "180", label: "6 months" }]} />
            <TextField label="Street or ZIP" hint="For example 02115" />
          </div>
        </Sheet>
      </Block>

      <Block title="Tabs (ARIA tabs)">
        <div className="w-full">
          <Tabs label={`Restaurant sections, ${t}`} tabs={[
            { id: "overview", label: "Overview", panel: <p>Latest result, SafePlate's estimate, and what was found.</p> },
            { id: "inspections", label: "Inspections", count: 7, panel: <p>Every City inspection, newest first.</p> },
            { id: "reviews", label: "Reviews", disabled: true, panel: null },
          ]} />
        </div>
      </Block>

      <Block title="Segmented">
        <Segmented label="Inspected in the last" value={seg} onChange={setSeg}
          options={[{ id: "30", label: "30 days" }, { id: "90", label: "90 days" }, { id: "180", label: "6 months" }, { id: "365", label: "12 months", disabled: true }]} />
      </Block>

      <Block title="TextField">
        <div className="grid w-full max-w-md gap-5">
          <TextField label="Name" autoComplete="name" />
          <TextField label="Email" type="email" autoComplete="email" hint="We send alerts here. Never shared." />
          <TextField label="Email (error)" type="email" defaultValue="rafay@" error="Enter an email address like name@example.com." />
          <TextField label="Password" type="password" autoComplete="new-password" hint="At least 12 characters." />
          <TextField label="Disabled" disabled defaultValue="Can't edit this" />
          <TextArea label="Review" hint="Plain text, up to 2,000 characters." />
        </div>
      </Block>

      <Block title="SearchField">
        <div className="grid w-full max-w-xl gap-4">
          <SearchField region={`Sample search, ${t}`} value={q} onChange={setQ} onSubmit={(v) => toast({ text: `Searched for “${v}”`, icon: "search" })} />
          <SearchField region={`Sample search, large, ${t}`} size="lg" placeholder="Restaurants or cuisines" />
          <SearchField region={`Sample search, disabled, ${t}`} disabled />
        </div>
      </Block>

      <Block title="Toast (aria-live, pauses on hover/focus)">
        <Button icon="check" onClick={() => toast({ text: "Following Sample Noodle House", icon: "check", action: { label: "Undo", sr: "following Sample Noodle House", onClick: () => toast({ text: "Unfollowed Sample Noodle House" }) } })}>Show toast</Button>
      </Block>

      <Block title="EmptyState and ErrorState">
        <div className="grid w-full gap-4 md:grid-cols-2">
          <EmptyState level={4} icon="follow" title="No places followed yet" body="Follow a place to get an alert when it has a new inspection result." actions={<Button to="/search" icon="search">Find places</Button>} />
          <EmptyState level={4} compact icon="search" title="No matches" body="Try a shorter name or another neighborhood." />
          <ErrorState level={4} onRetry={() => { setRetrying(true); setTimeout(() => setRetrying(false), 900); }} retrying={retrying} detail="503 · mock adapter" />
          <ErrorState level={4} compact title="Couldn't load alerts" onRetry={() => {}} />
        </div>
      </Block>

      <Block title="SectionHeader and Carousel">
        <div className="w-full">
          <SectionHeader level={4} title="Recently inspected near you" sub="Newest City results first" action={{ to: "/search?preset=recent" }} />
          <Carousel level={3} title={`Places you follow, ${t}`} sub="Newest result first" seeAll={{ to: "/following" }}
            items={[...PLACES, ...PLACES].map((p, i) => <PlaceCard key={i} place={{ ...p, licenseNo: `${p.licenseNo}-${i}` }} level={4} photo={PHOTOS[i % 4]} />)} />
          <Carousel level={3} title={`Most improved, ${t}`} items={[]} empty={<EmptyState level={4} compact title="Nothing here yet" body="No place passed again after a failed inspection this year." />} />
        </div>
      </Block>
      <p className="mt-8 text-sm text-ui-muted">Sample data only. {SUMMARY.businessName} and friends are not real places.</p>
    </div>
  );
}

const THEMES: { id: ThemePref; label: string }[] = [{ id: "light", label: "Light" }, { id: "dark", label: "Dark" }, { id: "system", label: "System" }];

export default function UiKitchen() {
  const prefs = usePreferences();
  return (
    <Screen title="UI kit" skeleton="record">
      <MobileHeader back={{ fallback: "/" }} title="UI kit" />
      <h1>UI kit</h1>
      <p className="mt-2 max-w-prose text-ui-muted">Every component in src/ui in its states, light and dark. Dev builds only.</p>
      <div className="mt-6 flex flex-wrap items-end gap-6">
        <Segmented label="Theme (whole app)" value={prefs.theme} onChange={prefs.setTheme} options={THEMES} />
        <Button pressed={prefs.reduceMotion} icon={prefs.reduceMotion ? "check" : "pause"} onClick={() => prefs.setReduceMotion(!prefs.reduceMotion)}>Reduce motion</Button>
      </div>
      {(["light", "dark"] as const).map((th) => (
        <section key={th} data-theme={th} className="mt-10 rounded-ui-xl border border-ui-line bg-ui-bg p-4 text-ui-text sm:p-6">
          <h2 className="mb-6">{th === "light" ? "Light" : "Dark"} theme</h2>
          <Gallery theme={th} />
        </section>
      ))}
    </Screen>
  );
}
