import { Inject, Injectable } from "@nestjs/common";

import { ComposioService } from "../composio.service.ts";

/**
 * Composio changes what its tools take and give, so we name the version that this file was written for. Before
 * you raise it, run `npm run check:maps`, which compares every call below with what Composio says of it.
 */
export const GOOGLE_MAPS_VERSION = "20261204_00";

/** The 7 Google Maps operations offered to Dolphin. */
export const GOOGLE_MAPS_TOOLS = {
  GOOGLE_MAPS_TEXT_SEARCH: ["textQuery", "fieldMask", "maxResultCount"],
  GOOGLE_MAPS_NEARBY_SEARCH: [
    "latitude",
    "longitude",
    "radius",
    "includedTypes",
    "excludedTypes",
    "fieldMask",
    "maxResultCount",
  ],
  GOOGLE_MAPS_GET_PLACE_DETAILS: ["name", "fieldMask", "regionCode", "languageCode", "sessionToken"],
  GOOGLE_MAPS_GET_ROUTE: [
    "origin_address",
    "destination_address",
    "travel_mode",
    "routing_preference",
    "avoid_tolls",
    "avoid_highways",
    "avoid_ferries",
    "compute_alternative_routes",
    "units",
    "language_code",
    "field_mask",
  ],
  GOOGLE_MAPS_COMPUTE_ROUTE_MATRIX: [
    "origins",
    "destinations",
    "travelMode",
    "routingPreference",
    "units",
    "languageCode",
    "fieldMask",
  ],
  GOOGLE_MAPS_GEOCODE_ADDRESS_WITH_QUERY: ["address_query", "region_code", "language_code"],
  GOOGLE_MAPS_GEOCODE_LOCATION: ["latitude", "longitude", "types", "regionCode", "languageCode"],
} as const satisfies Record<string, readonly string[]>;

/** Internal photo lookup used only by the authenticated chat preview endpoint (not exposed to the model). */
export const GOOGLE_MAPS_PHOTO_TOOL = "GOOGLE_MAPS_PLACE_PHOTO";

export const DEFAULT_PLACE_SEARCH_FIELD_MASK =
  "places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.types,places.businessStatus,places.googleMapsUri,places.photos,places.regularOpeningHours,places.nationalPhoneNumber,places.websiteUri";

export const DEFAULT_PLACE_DETAILS_FIELD_MASK =
  "id,displayName,formattedAddress,location,types,rating,userRatingCount,businessStatus,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,regularOpeningHours,reviews,photos";

export type MapsTool = keyof typeof GOOGLE_MAPS_TOOLS;

/** Whose Google Maps it is, with the id that Composio gave the account. */
export interface MapsAccount {
  userId: string;
  accountId: string;
}

/** Google Maps as Composio offers it. Access tracking and audit behavior live in `MapsService`. */
@Injectable()
export class MapsClient {
  constructor(@Inject(ComposioService) private readonly composio: ComposioService) {}

  /** Verifies that the connected Google Maps token works. Composio has no profile endpoint for Maps. */
  async verify(account: MapsAccount): Promise<void> {
    await this.call(account, "GOOGLE_MAPS_TEXT_SEARCH", {
      textQuery: "Google",
      maxResultCount: 1,
      fieldMask: "places.displayName",
    });
  }

  call<T extends MapsTool>(account: MapsAccount, tool: T, input: Record<string, unknown>): Promise<unknown> {
    const allowed = new Set<string>(GOOGLE_MAPS_TOOLS[tool]);
    const cleaned = Object.fromEntries(
      Object.entries(input).filter(([key, value]) => value !== undefined && allowed.has(key)),
    );
    return this.composio.run({ ...account, tool, version: GOOGLE_MAPS_VERSION, input: cleaned, isWrite: false });
  }

  /** Fetches a place photo through Composio for the authenticated chat preview card only. */
  fetchPhoto(account: MapsAccount, photoReference: string, maxWidth = 480): Promise<unknown> {
    return this.composio.run({
      ...account,
      tool: GOOGLE_MAPS_PHOTO_TOOL,
      version: GOOGLE_MAPS_VERSION,
      input: { photo_reference: photoReference, maxwidth: maxWidth },
      isWrite: false,
    });
  }
}
