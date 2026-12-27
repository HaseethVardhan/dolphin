import { Inject, Injectable, Logger } from "@nestjs/common";

import type { MapsAccess } from "../../agent-core/tools/maps-access.ts";
import { PrismaService } from "../../prisma.service.ts";
import { type ConnectionRow, ConnectionService } from "../connection.service.ts";
import { ConnectorError } from "../connector-error.ts";
import { createWorkspaceRunner, type WorkspaceReplyInfo } from "../workspace-runner.ts";
import {
  DEFAULT_PLACE_DETAILS_FIELD_MASK,
  DEFAULT_PLACE_SEARCH_FIELD_MASK,
  type MapsAccount,
  MapsClient,
} from "./maps-client.ts";

const PHOTO_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_REF = /^(?:places\/[A-Za-z0-9_-]+\/photos\/)?[A-Za-z0-9_+/=-]+$/;

/** Returns the caller's fieldMask if non-empty, otherwise the default mask. */
function fieldMaskOf(raw: unknown, fallback: string): string {
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : fallback;
}

/** Keeps Google Places responses compact so they stay under the runtime's 20 KB tool output limit. */
function compactPlaceData(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.places)) {
    return { ...obj, places: obj.places.map(compactPlace) };
  }
  if (obj.displayName !== undefined || obj.photos !== undefined) {
    return compactPlace(obj);
  }
  return raw;
}

function compactPlace(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const place = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...place };
  if (Array.isArray(place.photos)) {
    const first = place.photos[0];
    const name =
      first && typeof first === "object" && !Array.isArray(first) && typeof (first as Record<string, unknown>).name === "string"
        ? (first as Record<string, unknown>).name
        : undefined;
    if (name) out.photos = [{ name }];
    else delete out.photos;
  }
  if (place.regularOpeningHours && typeof place.regularOpeningHours === "object" && !Array.isArray(place.regularOpeningHours)) {
    const hours = place.regularOpeningHours as Record<string, unknown>;
    out.regularOpeningHours = {
      ...(typeof hours.openNow === "boolean" ? { openNow: hours.openNow } : {}),
      ...(Array.isArray(hours.weekdayDescriptions) ? { weekdayDescriptions: hours.weekdayDescriptions } : {}),
    };
  }
  return out;
}

/** What Dolphin may do in Google Maps for a user. Read-only; executes directly when requested. */
@Injectable()
export class MapsService {
  private readonly logger = new Logger(MapsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConnectionService) private readonly connections: ConnectionService,
    @Inject(MapsClient) private readonly maps: MapsClient,
  ) {}

  async connectionOf(userId: string): Promise<ConnectionRow | undefined> {
    const row = await this.connections.find(userId, "google_maps");
    return row?.status === "active" ? row : undefined;
  }

  open(row: ConnectionRow, info: WorkspaceReplyInfo): MapsAccess {
    const account: MapsAccount = { userId: row.userId, accountId: row.vendorConnectionId };
    const { read } = createWorkspaceRunner({
      connectorId: "google_maps",
      serviceName: "Google Maps",
      prisma: this.prisma,
      connections: this.connections,
      logger: this.logger,
      row,
      info,
    });

    return {
      account: row.externalAccount,
      textSearch: (input) =>
        read(async () =>
          compactPlaceData(
            await this.maps.call(account, "GOOGLE_MAPS_TEXT_SEARCH", {
              ...input,
              fieldMask: fieldMaskOf(input.fieldMask, DEFAULT_PLACE_SEARCH_FIELD_MASK),
            }),
          ),
        ),
      nearbySearch: (input) =>
        read(async () =>
          compactPlaceData(
            await this.maps.call(account, "GOOGLE_MAPS_NEARBY_SEARCH", {
              ...input,
              fieldMask: fieldMaskOf(input.fieldMask, DEFAULT_PLACE_SEARCH_FIELD_MASK),
            }),
          ),
        ),
      getPlaceDetails: (input) =>
        read(async () =>
          compactPlaceData(
            await this.maps.call(account, "GOOGLE_MAPS_GET_PLACE_DETAILS", {
              ...input,
              fieldMask: fieldMaskOf(input.fieldMask, DEFAULT_PLACE_DETAILS_FIELD_MASK),
            }),
          ),
        ),
      getRoute: (input) =>
        read(() =>
          this.maps.call(account, "GOOGLE_MAPS_GET_ROUTE", {
            ...input,
            units: input.units ?? "METRIC",
          }),
        ),
      computeRouteMatrix: (input) =>
        read(() =>
          this.maps.call(account, "GOOGLE_MAPS_COMPUTE_ROUTE_MATRIX", {
            ...input,
            units: input.units ?? "METRIC",
          }),
        ),
      geocodeAddress: (input) =>
        read(() => this.maps.call(account, "GOOGLE_MAPS_GEOCODE_ADDRESS_WITH_QUERY", input)),
      geocodeLocation: (input) =>
        read(() => this.maps.call(account, "GOOGLE_MAPS_GEOCODE_LOCATION", input)),
    };
  }

  /** Fetches bytes for a Google Place photo using the signed-in user's connected Maps account. */
  async getPlacePhoto(
    userId: string,
    photoRef: string,
    maxWidth = 480,
  ): Promise<{ bytes: Buffer; contentType: string }> {
    const trimmed = photoRef.trim();
    if (!trimmed || trimmed.length > 512 || trimmed.includes("..") || !ALLOWED_PHOTO_REF.test(trimmed)) {
      throw new ConnectorError("invalid", "Invalid photo reference.");
    }
    const row = await this.connectionOf(userId);
    if (!row) throw new ConnectorError("not_connected", "Google Maps is not connected.");
    const width = Math.min(800, Math.max(100, Math.round(maxWidth)));

    let raw: unknown;
    try {
      raw = await this.maps.fetchPhoto({ userId, accountId: row.vendorConnectionId }, trimmed, width);
    } catch (error) {
      if (error instanceof ConnectorError && error.reason === "reconnect") await this.connections.markEnded(row);
      throw error;
    }

    const extracted = extractPhotoPayload(raw);
    if (!extracted) {
      throw new ConnectorError("not_found", "Place photo is not available.");
    }
    if ("bytes" in extracted) {
      if (extracted.bytes.length === 0 || extracted.bytes.length > MAX_PHOTO_BYTES) {
        throw new ConnectorError("not_found", "Place photo is not available.");
      }
      return extracted;
    }

    const parsedUrl = validatePhotoUrl(extracted.url);
    const response = await fetchSafe(parsedUrl, AbortSignal.timeout(PHOTO_TIMEOUT_MS));
    if (!response.ok) {
      throw new ConnectorError("not_found", "Place photo is not available.");
    }
    const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    if (!contentType.startsWith("image/")) {
      throw new ConnectorError("not_found", "Place photo is not available.");
    }
    const declaredSize = Number(response.headers.get("content-length") ?? 0);
    if (declaredSize > MAX_PHOTO_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw new ConnectorError("not_found", "Place photo is too large.");
    }
    const bytes = await readBounded(response, MAX_PHOTO_BYTES);
    if (bytes.length === 0) throw new ConnectorError("not_found", "Place photo is not available.");
    return { bytes, contentType };
  }
}

function extractPhotoPayload(raw: unknown): { bytes: Buffer; contentType: string } | { url: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  for (const key of ["photoUri", "photo_uri", "image_url", "s3url", "url"]) {
    const val = obj[key];
    if (typeof val === "string" && /^https:\/\//i.test(val)) return { url: val };
  }
  for (const nestedKey of ["photo", "image", "file", "data", "response_data"]) {
    const nested = obj[nestedKey];
    if (nested && typeof nested === "object") {
      const found = extractPhotoPayload(nested);
      if (found) return found;
    }
  }
  const base64 = obj.base64 ?? obj.image_base64 ?? obj.content;
  if (typeof base64 === "string" && base64.length > 0) {
    const dataUri = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(base64);
    if (dataUri) {
      return { contentType: dataUri[1].toLowerCase(), bytes: Buffer.from(dataUri[2], "base64") };
    }
    const mime = typeof obj.mime_type === "string" ? obj.mime_type : typeof obj.mimetype === "string" ? obj.mimetype : "image/jpeg";
    if (mime.startsWith("image/")) {
      return { contentType: mime.toLowerCase(), bytes: Buffer.from(base64, "base64") };
    }
  }
  return null;
}

async function fetchSafe(url: URL, signal: AbortSignal): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, { signal, redirect: "manual" }).catch((error) => {
      throw new ConnectorError("unavailable", "Could not load the place photo.", { cause: error });
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        throw new ConnectorError("not_found", "Place photo is not available.");
      }
      current = validatePhotoUrl(new URL(location, current).toString());
      continue;
    }
    return response;
  }
  throw new ConnectorError("not_found", "Place photo is not available.");
}

function validatePhotoUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ConnectorError("not_found", "Place photo address is invalid.");
  }
  if (parsed.protocol !== "https:") {
    throw new ConnectorError("not_found", "Place photo address is not allowed.");
  }
  return parsed;
}

async function readBounded(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new ConnectorError("not_found", "Place photo is too large.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}
