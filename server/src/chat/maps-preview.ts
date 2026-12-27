import type { ModelMessage } from "ai";

const MAX_PLACES = 6;
const MAPS_PLACE_TOOLS = new Set([
  "maps_text_search",
  "maps_nearby_search",
  "maps_get_place_details",
  "maps_geocode_address",
  "maps_geocode_location",
]);

export interface PlacePreview {
  id: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  ratingCount: number | null;
  mapsUrl: string | null;
  photoRef: string | null;
}

export interface RoutePreview {
  origin: string;
  destination: string;
  travelMode: string | null;
  distanceText: string | null;
  durationText: string | null;
  mapsUrl: string;
}

export interface MapsPreview {
  places: PlacePreview[];
  route: RoutePreview | null;
}

/** Extracts compact, safe place and route preview cards from Maps tool results stored in `steps`. */
export function extractMapsPreview(steps: ModelMessage[]): MapsPreview {
  const inputs = new Map<string, Record<string, unknown>>();
  for (const message of steps) {
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    for (const part of message.content) {
      if (part.type === "tool-call" && part.toolName === "maps_get_route" && isRecord(part.input)) {
        inputs.set(part.toolCallId, part.input);
      }
    }
  }

  const places: PlacePreview[] = [];
  const seen = new Set<string>();
  let route: RoutePreview | null = null;

  for (const message of steps) {
    if (message.role !== "tool") continue;
    for (const part of message.content) {
      if (part.type !== "tool-result" || part.output.type.startsWith("error")) continue;
      const value = part.output.type === "json" ? part.output.value : null;
      if (value === null) continue;

      if (MAPS_PLACE_TOOLS.has(part.toolName)) {
        for (const place of placesFrom(part.toolName, value)) {
          const key = place.id || `${place.name.toLowerCase()}|${place.lat ?? ""}|${place.lng ?? ""}`;
          if (seen.has(key)) continue;
          seen.add(key);
          places.push(place);
          if (places.length >= MAX_PLACES) break;
        }
      } else if (part.toolName === "maps_get_route") {
        const input = inputs.get(part.toolCallId);
        const extracted = routeFrom(value, input);
        if (extracted) route = extracted;
      }
    }
  }

  return { places: places.slice(0, MAX_PLACES), route };
}

function placesFrom(toolName: string, raw: unknown): PlacePreview[] {
  const obj = unwrapData(raw);
  if (!obj) return [];

  if (toolName === "maps_get_place_details") {
    const place = normalizePlace(obj);
    return place ? [place] : [];
  }

  if (toolName === "maps_text_search" || toolName === "maps_nearby_search") {
    const list = Array.isArray(obj.places) ? obj.places : [];
    return list.map(normalizePlace).filter((item): item is PlacePreview => item !== null);
  }

  const list = Array.isArray(obj.results) ? obj.results : [];
  return list
    .map(normalizeGeocodeResult)
    .filter((item): item is PlacePreview => item !== null)
    .slice(0, 3);
}

function normalizePlace(raw: unknown): PlacePreview | null {
  if (!isRecord(raw)) return null;
  const displayName = isRecord(raw.displayName) ? raw.displayName.text : raw.displayName;
  const name = str(displayName) ?? str(raw.name_text) ?? str(raw.formattedAddress);
  if (!name) return null;

  const loc = isRecord(raw.location) ? raw.location : null;
  const lat = num(loc?.latitude) ?? num(loc?.lat);
  const lng = num(loc?.longitude) ?? num(loc?.lng);
  const id = str(raw.id) ?? str(raw.place_id) ?? `${name}-${lat ?? 0}-${lng ?? 0}`;
  const address = str(raw.formattedAddress) ?? str(raw.shortFormattedAddress);
  const rating = num(raw.rating);
  const ratingCount = num(raw.userRatingCount);
  const mapsUrl = safeHttps(raw.googleMapsUri) ?? (lat !== null && lng !== null ? searchUrl(lat, lng, id) : null);
  const photoRef = extractPhotoRef(raw.photos);

  return { id, name, address, lat, lng, rating, ratingCount, mapsUrl, photoRef };
}

function normalizeGeocodeResult(raw: unknown): PlacePreview | null {
  if (!isRecord(raw)) return null;
  const address = str(raw.formatted_address) ?? str(raw.formattedAddress);
  const geometry = isRecord(raw.geometry) ? raw.geometry : null;
  const loc = isRecord(geometry?.location) ? geometry.location : isRecord(raw.location) ? raw.location : null;
  const lat = num(loc?.lat) ?? num(loc?.latitude);
  const lng = num(loc?.lng) ?? num(loc?.longitude);
  if (!address && (lat === null || lng === null)) return null;
  const id = str(raw.place_id) ?? str(raw.placeId) ?? `${lat ?? 0},${lng ?? 0}`;
  const name = address ?? `${lat?.toFixed(5)}, ${lng?.toFixed(5)}`;
  const mapsUrl = lat !== null && lng !== null ? searchUrl(lat, lng, str(raw.place_id) ?? str(raw.placeId)) : null;

  return { id, name, address, lat, lng, rating: null, ratingCount: null, mapsUrl, photoRef: null };
}

function routeFrom(raw: unknown, input?: Record<string, unknown>): RoutePreview | null {
  const origin = str(input?.origin_address);
  const destination = str(input?.destination_address);
  if (!origin || !destination) return null;
  const obj = unwrapData(raw);
  const first = obj && Array.isArray(obj.routes) && isRecord(obj.routes[0]) ? obj.routes[0] : null;
  if (!first) return null;

  const localized = isRecord(first.localizedValues) ? first.localizedValues : null;
  const distText = isRecord(localized?.distance) ? str(localized.distance.text) : null;
  const durText = isRecord(localized?.duration) ? str(localized.duration.text) : null;
  const meters = num(first.distanceMeters);
  const mode = str(input?.travel_mode);
  const units = str(input?.units) ?? "METRIC";

  return {
    origin,
    destination,
    travelMode: mode,
    distanceText: distText ?? (meters !== null ? formatDistance(meters, units) : null),
    durationText: durText ?? formatDuration(str(first.duration)),
    mapsUrl: directionsUrl(origin, destination, mode),
  };
}

function formatDistance(meters: number, units: string): string {
  if (units === "IMPERIAL") {
    const miles = meters / 1609.344;
    return miles >= 0.1 ? `${miles.toFixed(1)} mi` : `${Math.round(meters * 3.28084)} ft`;
  }
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatDuration(raw: string | null): string | null {
  if (!raw) return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(raw.trim());
  if (!match) return raw;
  const totalMinutes = Math.max(1, Math.round(Number(match[1]) / 60));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours} hr` : `${hours} hr ${mins} min`;
}

function extractPhotoRef(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const first = raw[0];
  if (!isRecord(first)) return null;
  const ref = str(first.name) ?? str(first.photo_reference);
  if (!ref || ref.length > 512 || ref.includes("..") || !/^(?:places\/[A-Za-z0-9_-]+\/photos\/)?[A-Za-z0-9_+/=-]+$/.test(ref)) {
    return null;
  }
  return ref;
}

function unwrapData(raw: unknown): Record<string, unknown> | null {
  let current: unknown = raw;
  for (let depth = 0; depth < 2 && isRecord(current); depth++) {
    if (isRecord(current.data)) {
      current = current.data;
      continue;
    }
    if (isRecord(current.response_data)) {
      current = current.response_data;
      continue;
    }
    return current;
  }
  return isRecord(current) ? current : null;
}

function searchUrl(lat: number, lng: number, placeId?: string | null): string {
  const params = new URLSearchParams({ api: "1", query: `${lat},${lng}` });
  if (placeId && /^ChIJ[A-Za-z0-9_-]+$/.test(placeId)) params.set("query_place_id", placeId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

function directionsUrl(origin: string, destination: string, mode: string | null): string {
  const modeMap: Record<string, string> = {
    DRIVE: "driving",
    TWO_WHEELER: "driving",
    WALK: "walking",
    BICYCLE: "bicycling",
    TRANSIT: "transit",
  };
  const params = new URLSearchParams({ api: "1", origin, destination });
  if (mode && modeMap[mode]) params.set("travelmode", modeMap[mode]);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function safeHttps(value: unknown): string | null {
  const s = str(value);
  return s && /^https:\/\//i.test(s) ? s : null;
}
