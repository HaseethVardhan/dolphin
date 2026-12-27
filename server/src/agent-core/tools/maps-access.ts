import { z } from "zod";

/** Google Maps access for one reply. What the tools give the model is what these return. */
export type MapsAccess = {
  /** The account label shown to the model. */
  account: string;
  textSearch: (input: Record<string, unknown>) => Promise<unknown>;
  nearbySearch: (input: Record<string, unknown>) => Promise<unknown>;
  getPlaceDetails: (input: Record<string, unknown>) => Promise<unknown>;
  getRoute: (input: Record<string, unknown>) => Promise<unknown>;
  computeRouteMatrix: (input: Record<string, unknown>) => Promise<unknown>;
  geocodeAddress: (input: Record<string, unknown>) => Promise<unknown>;
  geocodeLocation: (input: Record<string, unknown>) => Promise<unknown>;
};

export const mapsAccessSchema = z.custom<MapsAccess>();
