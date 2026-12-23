/** Privacy: what SafePlate stores, what it never stores (your location), the sign-in cookie, and how to delete it. */
import { MobileHeader, Screen } from "../../app";
import { getMockControl } from "../../data";
import { Button } from "../../ui";
import { DocHead, DocLinks, DocList, DocSection } from "../about/doc";

export default function PrivacyScreen() {
  const demo = !!getMockControl();
  return (
    <Screen title="Privacy" skeleton="record">
      <MobileHeader back />
      <div className="dc">
        <DocHead
          title="Privacy"
          lead="SafePlate keeps as little about you as it can. Here is what it stores, what it never stores, and how to delete your account."
        />
        <div className="dc-secs">
          <DocSection icon="pin" title="Your location">
            <p>When you choose Your location, your device's position goes with that one search to find places near you. It is never stored or logged, in your browser or on our servers.</p>
            <p>Without it, SafePlate measures distances from a demo point near Northeastern, and says so wherever it does.</p>
          </DocSection>
          <DocSection icon="lock" title="Signing in">
            <p>You sign in with your Google account. Google tells SafePlate your name, your email address and an account number; SafePlate never sees your Google password.</p>
            <p>Signing in sets one cookie that keeps you signed in. It holds a random token; our database keeps only a one-way hash of it, never the token itself. It ends when you sign out, after 7 days without use, or after 30 days.</p>
            <p>There are no advertising or tracking cookies. Browsing, searching and the map work without an account.</p>
          </DocSection>
          <DocSection icon="user" title="What an account keeps">
            <DocList
              items={[
                { icon: "mail", title: "Email address", line: "From Google, to recognize your account. Never shared or sold." },
                { icon: "user", title: "Display name", line: "Your name on Google, shown next to any review you post." },
                { icon: "lock", title: "Google account number", line: "So Google sign-in finds your account next time. No password is ever stored." },
                { icon: "follow", title: "Places you follow", line: "And the date you started following each one." },
                { icon: "bell", title: "Your alerts", line: "Which inspection each one is about, when it arrived, and whether you've read it." },
                { icon: "utensils", title: "Reviews you post", line: "Your rating and text, with your display name." },
              ]}
            />
          </DocSection>
          <DocSection icon="settings" title="Saved in this browser">
            <p>Your theme, the Reduce motion switch and whether the sidebar is open are saved in this browser's storage. They don't leave your device.</p>
            {demo ? <p className="dc-muted">This version runs on demo data: demo accounts, follows and alerts live only in this browser tab and are gone when you close it.</p> : null}
          </DocSection>
          <DocSection icon="map" title="Map tiles">
            <p>The Nearby map loads its tiles from OpenStreetMap's servers. Like any website, they see your IP address and which map area is shown.</p>
          </DocSection>
          <DocSection icon="trash" title="Deleting your account">
            <p>Go to Account, then Data and privacy, then Delete account. After you confirm, your account, follows, alerts, reviews and sign-in sessions are deleted at once.</p>
            <p>City inspection results stay public: they are the City's records, not yours.</p>
            <div className="dc-acts"><Button to="/account" icon="user">Open Account</Button></div>
          </DocSection>
          <DocSection icon="database" title="Where the data comes from">
            <p>Data: City of Boston, Analyze Boston. Inspection results come from the Food Establishment Inspections dataset and licensed places from the Active Food Establishment Licenses dataset.</p>
          </DocSection>
        </div>
        <DocLinks here="privacy" />
      </div>
    </Screen>
  );
}
