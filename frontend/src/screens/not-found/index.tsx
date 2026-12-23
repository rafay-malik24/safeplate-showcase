/** 404: any path the app doesn't know. Calm and factual, in the kit's empty-state language, with a way back. */
import { MobileHeader, Screen } from "../../app";
import { Button, Icon } from "../../ui";

const TAB = { sp: { nav: "tab" as const } };

export default function NotFoundScreen() {
  return (
    <Screen title="Page not found" skeleton="record">
      <MobileHeader back={{ fallback: "/" }} />
      <div className="uk-empty" style={{ marginTop: 24, paddingBlock: 56, borderStyle: "solid", borderColor: "var(--ui-line)", background: "var(--ui-surface)" }}>
        <span className="uk-empty__icon" aria-hidden="true"><Icon name="search" size={24} /></span>
        <h1 className="uk-empty__title" style={{ fontSize: "var(--ui-fs-2xl)", lineHeight: "var(--ui-lh-2xl)" }}>Page not found</h1>
        <p className="uk-empty__body" style={{ fontSize: "var(--ui-fs-md)", lineHeight: "var(--ui-lh-md)" }}>
          There's no page at this address. It may have moved, or the link may have a typo.
        </p>
        <div className="uk-empty__actions" style={{ marginTop: 12 }}>
          <Button to="/" state={TAB} variant="primary" icon="home">Go to Home</Button>
          <Button to="/search" state={TAB} icon="search">Search restaurants</Button>
        </div>
      </div>
    </Screen>
  );
}
