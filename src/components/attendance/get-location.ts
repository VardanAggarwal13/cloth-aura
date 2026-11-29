/** What check-in / check-out sends along: the browser's position, or why it could not give one. */
export type LocationPayload = { location: { lat: number; lng: number; accuracy: number } } | { locationStatus: "denied" | "unavailable" | "timeout" | "unsupported" };

/**
 * Asks the browser for the current position (GPS / Wi-Fi / network). The browser shows its own permission prompt the first time.
 * Always resolves: a refusal, a timeout or an unsupported browser is returned as a status, never thrown.
 * Location only works on https:// pages (and localhost).
 */
export function getLocation(): Promise<LocationPayload> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation || !window.isSecureContext) return resolve({ locationStatus: "unsupported" });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ location: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } }),
      (e) => resolve({ locationStatus: e.code === e.PERMISSION_DENIED ? "denied" : e.code === e.TIMEOUT ? "timeout" : "unavailable" }),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    );
  });
}
