export interface Coordinates {
  latitude: number
  longitude: number
}

const EARTH_RADIUS_M = 6_371_000
const radians = (degrees: number) => (degrees * Math.PI) / 180

/** المسافة المستقيمة بالأمتار (haversine) */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const dLat = radians(b.latitude - a.latitude)
  const dLng = radians(b.longitude - a.longitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** 6 منازل = نحو 11 سم: أدق من أي GPS */
export function roundCoordinates({ latitude, longitude }: Coordinates): Coordinates {
  const round = (value: number) => Math.round(value * 1e6) / 1e6
  return { latitude: round(latitude), longitude: round(longitude) }
}

/** موقع الصالون من صف الإعدادات، أو null قبل تحديده */
export function shopLocation(row: {
  latitude: number | null
  longitude: number | null
}): Coordinates | null {
  const { latitude, longitude } = row
  return latitude == null || longitude == null ? null : { latitude, longitude }
}
