/** Terms: information, not legal or health advice; check with the City; accounts and reviews; not affiliated. */
import { MobileHeader, Screen } from "../../app";
import { DocHead, DocLinks, DocSection } from "../about/doc";

export default function TermsScreen() {
  return (
    <Screen title="Terms" skeleton="record">
      <MobileHeader back />
      <div className="dc">
        <DocHead title="Terms" lead="SafePlate Boston is an informational student project. Using it means you accept these terms." />
        <div className="dc-secs">
          <DocSection icon="info" title="Information, not advice">
            <p>Results come from the City of Boston's inspection records. Each one describes what an inspector saw on the day of that visit, not every meal a place serves.</p>
            <p>Nothing here is legal or health advice. SafePlate's risk estimate is our own calculation, not an official City grade.</p>
          </DocSection>
          <DocSection icon="shield" title="Check with the City">
            <p>We load the City's data as it is published and show each result with its date, but records can arrive late, be corrected or be incomplete. The City of Boston's own records are the source of truth: check them before any decision that matters.</p>
          </DocSection>
          <DocSection icon="user" title="Your account">
            <p>Keep your Google account secure: anyone signed in to it can use your SafePlate account. You can delete your account at any time from Account.</p>
            <p>Reviews should describe your own visit. Reviews that are abusive, off-topic or include someone's personal details may be removed.</p>
          </DocSection>
          <DocSection icon="eye" title="Names and photos">
            <p>Restaurant names appear as they are in the City's records. Photos are illustrative stock photos and never show the inspected restaurant.</p>
          </DocSection>
          <DocSection icon="database" title="Not affiliated with the City">
            <p>Data: City of Boston, Analyze Boston. SafePlate Boston isn't affiliated with or endorsed by the City of Boston.</p>
          </DocSection>
        </div>
        <p className="dc-updated">Last updated Dec 2, 2026. If these terms change, this date changes too.</p>
        <DocLinks here="terms" />
      </div>
    </Screen>
  );
}
