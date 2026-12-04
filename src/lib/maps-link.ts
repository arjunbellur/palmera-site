/** A Google Maps link that opens at a coordinate (Google's documented
 *  "search" URL form). Written when a place is set with the map pin picker. */
export const mapsLinkFor = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`

/**
 * Pull coordinates out of a pasted Google Maps URL when they're present.
 * Handles the common shapes: ".../@14.71,-17.46,15z", "?q=14.71,-17.46",
 * and the place-detail "!3d14.71!4d-17.46". Short links (maps.app.goo.gl)
 * carry no coordinates client-side — those parse as null and the app side
 * resolves the link itself.
 */
export function parseMapsLink(url: string): { lat: number; lng: number } | null {
  // Order matters. In a place link "!3d…!4d…" is the place itself, while
  // "@lat,lng" is only where the map view was centred (it can be a few
  // hundred metres off), so the place wins when both are there.
  const patterns = [
    /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /[?&]q=(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?&]query=(-?\d{1,3}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i,
    /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
  ]
  for (const p of patterns) {
    const m = url.match(p)
    if (m) {
      const lat = parseFloat(m[1]); const lng = parseFloat(m[2])
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }
    }
  }
  return null
}
