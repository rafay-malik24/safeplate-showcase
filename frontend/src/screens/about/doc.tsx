/** Shared layout for the Privacy, About and Terms pages: page head, sections (icon + h2 + body), icon rows. */
import "./doc.css";
import type { ReactNode } from "react";
import { Icon, TextLink, type IconName } from "../../ui";

export function DocHead({ title, lead, eyebrow }: { title: string; lead: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="dc-head">
      {eyebrow ? <p className="dc-eyebrow">{eyebrow}</p> : null}
      <h1 className="dc-title">{title}</h1>
      <p className="dc-lead">{lead}</p>
    </div>
  );
}

export function DocSection({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <section className="dc-sec">
      <div className="dc-sec__head">
        <span className="dc-ic" aria-hidden="true"><Icon name={icon} size={20} /></span>
        <h2>{title}</h2>
      </div>
      <div className="dc-body">{children}</div>
    </section>
  );
}

export function DocList({ items }: { items: { icon: IconName; title: string; line: ReactNode }[] }) {
  return (
    <ul className="dc-list" role="list">
      {items.map((x) => (
        <li key={x.title}>
          <Icon name={x.icon} size={20} />
          <div><b>{x.title}</b><span>{x.line}</span></div>
        </li>
      ))}
    </ul>
  );
}

/** the other two pages (+ Account), at the end of each */
export function DocLinks({ here }: { here: "privacy" | "about" | "terms" }) {
  const all = [
    { id: "about", to: "/about", label: "About" },
    { id: "privacy", to: "/privacy", label: "Privacy" },
    { id: "terms", to: "/terms", label: "Terms" },
    { id: "account", to: "/account", label: "Account" },
  ].filter((x) => x.id !== here);
  return (
    <nav className="dc-links" aria-label="More about SafePlate">
      {all.map((x) => <TextLink key={x.id} to={x.to}>{x.label}</TextLink>)}
    </nav>
  );
}
