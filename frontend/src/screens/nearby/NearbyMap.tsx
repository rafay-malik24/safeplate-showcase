/**
 * Picks the Nearby map: Google Maps when VITE_GOOGLE_MAPS_API_KEY is set and Google accepts it, otherwise (no key,
 * refused key, script blocked or offline) the Leaflet + OpenStreetMap map. Both take the same props.
 */
import { useEffect, useState } from "react";
import { googleMapsEnabled, loadGoogleMaps, onGoogleMapsFailure } from "./googleMaps";
import { GooglePinMap } from "./GooglePinMap";
import { PinMap, type PinMapProps } from "./PinMap";

export function NearbyMap(props: PinMapProps) {
  const [google, setGoogle] = useState(googleMapsEnabled);
  useEffect(() => {
    if (!google) return;
    const off = onGoogleMapsFailure(() => setGoogle(false));
    loadGoogleMaps().catch(() => setGoogle(false));
    return off;
  }, [google]);
  return google ? <GooglePinMap {...props} /> : <PinMap {...props} />;
}
