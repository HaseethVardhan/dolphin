import { tool } from "ai";
import { z } from "zod";

import { shorten } from "../runtime/messages.ts";
import { mapsAccessSchema } from "./maps-access.ts";

const LONGEST_SUBJECT = 60;

const travelMode = z
  .enum(["DRIVE", "BICYCLE", "WALK", "TWO_WHEELER", "TRANSIT"])
  .describe("Travel mode: `DRIVE`, `BICYCLE`, `WALK`, `TWO_WHEELER`, or `TRANSIT`.");

const routingPreference = z
  .enum(["ROUTING_PREFERENCE_UNSPECIFIED", "TRAFFIC_UNAWARE", "TRAFFIC_AWARE", "TRAFFIC_AWARE_OPTIMAL"])
  .describe("How traffic should be factored into route calculations.");

const units = z
  .enum(["METRIC", "IMPERIAL"])
  .describe("Unit system for human-readable distances (`METRIC` for km, `IMPERIAL` for miles).");

const locationPoint = z
  .object({
    address: z.string().trim().min(1).max(400).optional().describe("Address string. Provide either `address` or `latitude`+`longitude`."),
    latitude: z.number().min(-90).max(90).optional().describe("Latitude in decimal degrees."),
    longitude: z.number().min(-180).max(180).optional().describe("Longitude in decimal degrees."),
  })
  .refine(
    (point) => Boolean(point.address) || (point.latitude !== undefined && point.longitude !== undefined),
    "Provide either `address` or both `latitude` and `longitude`.",
  );

export function mapsSubjectOf(key: string) {
  return (input: Record<string, unknown>): string | null => {
    const value = input[key];
    if (typeof value !== "string") return null;
    const trimmed = value.trim().replace(/\s+/g, " ");
    return trimmed ? shorten(trimmed, LONGEST_SUBJECT) : null;
  };
}

export function mapsRouteSubjectOf(input: Record<string, unknown>): string | null {
  const origin = typeof input.origin_address === "string" ? input.origin_address.trim() : "";
  const destination = typeof input.destination_address === "string" ? input.destination_address.trim() : "";
  if (!origin && !destination) return null;
  const label = origin && destination ? `${origin} to ${destination}` : origin || destination;
  return shorten(label.replace(/\s+/g, " "), LONGEST_SUBJECT);
}

const mapsTextSearch = tool({
  description:
    "Search for places on Google Maps using natural language (e.g. \"best biryani restaurants in Vizag\", \"coffee shops in Indiranagar\"). Returns names, addresses, coordinates, ratings, opening hours, and place IDs.",
  inputSchema: z.object({
    textQuery: z.string().trim().min(1).max(400).describe("Natural language place query including city or area when possible."),
    maxResultCount: z.number().int().min(1).max(20).optional().describe("Maximum number of places to return (1-20, default 10)."),
    fieldMask: z.string().trim().max(1_000).optional().describe("Optional comma-separated Google Places fields. Omit for recommended defaults."),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.textSearch(input),
});

const mapsNearbySearch = tool({
  description:
    "Find nearby places around latitude/longitude coordinates within a radius in meters, optionally filtered by category types (e.g. `atm`, `hospital`, `cafe`, `restaurant`, `pharmacy`, `bank`, `park`).",
  inputSchema: z.object({
    latitude: z.number().min(-90).max(90).describe("Latitude of the search center in decimal degrees."),
    longitude: z.number().min(-180).max(180).describe("Longitude of the search center in decimal degrees."),
    radius: z.number().gt(0).max(50_000).describe("Search radius in meters (up to 50000)."),
    includedTypes: z
      .array(z.string().trim().min(1).max(80))
      .max(50)
      .optional()
      .describe("Place types to include, e.g. `[\"atm\"]`, `[\"hospital\"]`, `[\"cafe\"]`. Use specific types instead of `food`."),
    excludedTypes: z.array(z.string().trim().min(1).max(80)).max(50).optional().describe("Place types to exclude."),
    maxResultCount: z.number().int().min(1).max(20).optional().describe("Maximum number of places to return (1-20, default 10)."),
    fieldMask: z.string().trim().max(1_000).optional().describe("Optional comma-separated Google Places fields. Omit for recommended defaults."),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.nearbySearch(input),
});

const mapsGetPlaceDetails = tool({
  description:
    "Get full details for a specific place using its Google Place ID (from `maps_text_search` or `maps_nearby_search`): address, phone number, website, rating, reviews, opening hours, coordinates, and photos.",
  inputSchema: z.object({
    name: z.string().trim().min(1).max(300).describe("Google Place ID (e.g. `ChIJ...` or `places/ChIJ...`), not a business name."),
    fieldMask: z.string().trim().max(1_000).optional().describe("Optional comma-separated place fields. Omit for recommended defaults."),
    regionCode: z.string().trim().min(2).max(10).optional().describe("CLDR region code, e.g. `IN`, `US`."),
    languageCode: z.string().trim().min(2).max(20).optional().describe("BCP-47 language code, e.g. `en`."),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.getPlaceDetails(input),
});

const mapsGetRoute = tool({
  description:
    "Get directions, distance, and estimated travel time between an origin and destination (addresses or `lat,lng` coordinates).",
  inputSchema: z.object({
    origin_address: z.string().trim().min(1).max(400).describe("Starting address or `latitude,longitude`."),
    destination_address: z.string().trim().min(1).max(400).describe("Destination address or `latitude,longitude`."),
    travel_mode: travelMode.optional(),
    routing_preference: routingPreference.optional(),
    avoid_tolls: z.boolean().optional(),
    avoid_highways: z.boolean().optional(),
    avoid_ferries: z.boolean().optional(),
    compute_alternative_routes: z.boolean().optional(),
    units: units.optional(),
    language_code: z.string().trim().min(2).max(20).optional(),
    field_mask: z.string().trim().max(1_000).optional(),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.getRoute(input),
});

const mapsComputeRouteMatrix = tool({
  description:
    "Compare travel distances and durations across multiple origins and destinations in one call.",
  inputSchema: z.object({
    origins: z.array(locationPoint).min(1).max(25).describe("Origin locations (each with `address` or `latitude`+`longitude`)."),
    destinations: z.array(locationPoint).min(1).max(25).describe("Destination locations (each with `address` or `latitude`+`longitude`)."),
    travelMode: travelMode.optional(),
    routingPreference: routingPreference.optional(),
    units: units.optional(),
    languageCode: z.string().trim().min(2).max(20).optional(),
    fieldMask: z.string().trim().max(1_000).optional(),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.computeRouteMatrix(input),
});

const mapsGeocodeAddress = tool({
  description:
    "Convert a place name or street address into geographic coordinates (latitude and longitude).",
  inputSchema: z.object({
    address_query: z.string().trim().min(1).max(400).describe("Full address or place name including city, region, and country where possible."),
    region_code: z.string().trim().min(2).max(10).optional().describe("Two-character ccTLD region code, e.g. `IN`, `US`."),
    language_code: z.string().trim().min(2).max(20).optional().describe("Language code for results, e.g. `en`."),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.geocodeAddress(input),
});

const mapsGeocodeLocation = tool({
  description:
    "Convert latitude and longitude coordinates into a human-readable address (reverse geocoding).",
  inputSchema: z.object({
    latitude: z.number().min(-90).max(90).describe("Latitude in decimal degrees."),
    longitude: z.number().min(-180).max(180).describe("Longitude in decimal degrees."),
    types: z.array(z.string().trim().min(1).max(80)).max(20).optional().describe("Optional result type filters, e.g. `[\"street_address\", \"locality\"]`."),
    regionCode: z.string().trim().min(2).max(10).optional(),
    languageCode: z.string().trim().min(2).max(20).optional(),
  }),
  contextSchema: mapsAccessSchema,
  execute: (input, { context }) => context.geocodeLocation(input),
});

export const mapsTools = {
  maps_text_search: mapsTextSearch,
  maps_nearby_search: mapsNearbySearch,
  maps_get_place_details: mapsGetPlaceDetails,
  maps_get_route: mapsGetRoute,
  maps_compute_route_matrix: mapsComputeRouteMatrix,
  maps_geocode_address: mapsGeocodeAddress,
  maps_geocode_location: mapsGeocodeLocation,
};
