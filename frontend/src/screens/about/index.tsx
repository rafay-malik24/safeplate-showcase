/**
 * About: what SafePlate Boston is, where the data comes from and how often it updates, what the risk estimate is
 * (and how it's calculated), who made it, and the photo credits. Numbers come from the data release (useMeta).
 */
import { useId, useState } from "react";
import { MobileHeader, Screen } from "../../app";
import { useMeta } from "../../data";
import { MEDIA } from "../../media/manifest";
import { Icon, formatDate } from "../../ui";
import { DocHead, DocLinks, DocList, DocSection } from "./doc";

const loadedFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const n = (x: number) => x.toLocaleString("en-US");
const PHOTOS = MEDIA.filter((m) => m.kind === "photo");
const label = (id: string) => { const s = id.replace(/-/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };

export default function AboutScreen() {
  const meta = useMeta();
  const m = meta.data;
  const asOf = m?.asOf ? formatDate(m.asOf) : null;
  const s = m?.stats;
  return (
    <Screen title="About" skeleton="record" loading={meta.isPending}>
      <MobileHeader back />
      <div className="dc">
        <DocHead
          title="About SafePlate Boston"
          eyebrow={asOf ? <><Icon name="calendar" size={16} />Data as of {asOf}</> : null}
          lead="SafePlate Boston puts the City of Boston's restaurant inspection results in one place: each place's latest result and its date, what the inspector found, and how it has done over time."
        />
        <div className="dc-secs">
          <DocSection icon="database" title="Where the data comes from">
            <p>Data: City of Boston, Analyze Boston. Two public datasets: Food Establishment Inspections (every inspection result and the violations cited) and Active Food Establishment Licenses (the places that are open and licensed).</p>
            {s ? (
              <ul className="dc-stats" role="list" aria-label="This data release">
                <li><b>{n(s.inspections)}</b><span>inspections in the 12 months ending {formatDate(s.periodEnd)}</span></li>
                <li><b>{Math.round(s.passRate * 100)}%</b><span>of them passed</span></li>
                <li><b>{n(s.establishments)}</b><span>active licensed food establishments</span></li>
                <li><b>{s.neighborhoods}</b><span>neighborhoods</span></li>
              </ul>
            ) : null}
          </DocSection>
          <DocSection icon="history" title="How often it updates">
            <p>SafePlate loads the City's data on a regular schedule, as the City publishes it. Every result shows its inspection date, so you can always see how recent it is.</p>
            {m ? <p className="dc-muted">This release: data as of {asOf}, last loaded {loadedFmt.format(new Date(m.lastLoadedAt))}.</p> : null}
          </DocSection>
          <DocSection icon="chart" title="What the risk estimate is">
            <p>Risk is SafePlate's own estimate of how a place has done at its recent inspections: 0–100, lower is better. It is not an official City grade, and it doesn't replace the City's results.</p>
            <DocList
              items={[
                { icon: "calendar", title: "Last 24 months", line: "Only inspections from the last 24 months count, and newer ones count more." },
                { icon: "conditional", title: "Violations by severity", line: "Each violation counts by how serious the City rates it: minor 1, major 3, critical 5." },
                { icon: "fail", title: "Failed inspections", line: "Each failed inspection adds 8, and two or more fails in the window add 12 more." },
                { icon: "info", title: "Kept on a 0–100 scale", line: "The total is mapped so it never passes 100. With no inspections in the window there is no estimate." },
              ]}
            />
          </DocSection>
          <DocSection icon="user" title="Who made it">
            <p>Rafay Malik and Yaser Yusuf, for CS 3200 Database Design at Northeastern University.</p>
            <p className="dc-muted">A student project, not affiliated with or endorsed by the City of Boston.</p>
          </DocSection>
          <PhotoCredits />
          <DocSection icon="info" title="Also used">
            <p>Map: © OpenStreetMap contributors. Type: Geologica and SUSE Mono (SIL Open Font License). Icons: Tabler Icons (MIT License).</p>
          </DocSection>
        </div>
        <DocLinks here="about" />
      </div>
    </Screen>
  );
}

function PhotoCredits() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <DocSection icon="eye" title="Photos">
      <p>The City's data has no photos. The dish and room photos are illustrative stock photos from Unsplash and Pexels, used under the Unsplash License and the Pexels License. They never show the inspected restaurant.</p>
      <button type="button" className="dc-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{open ? "Hide photo credits" : `Show all ${PHOTOS.length} photo credits`}</span>
        <Icon name="chevron-down" size={18} />
      </button>
      <ul className="dc-credits" id={id} hidden={!open} role="list">
        {PHOTOS.map((p) => (
          <li key={p.id}>
            <span>{label(p.id)}:</span>
            <a href={p.credit.sourceUrl} target="_blank" rel="noopener noreferrer">
              {p.credit.author}<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <span>· {p.credit.license.replace(" License", "")}</span>
          </li>
        ))}
      </ul>
    </DocSection>
  );
}
