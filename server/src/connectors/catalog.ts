export const GOOGLE_MAPS_ENABLED = false;

/** The apps that a user can connect. `toolkit` is what Composio calls them. */
export const CONNECTORS = {
  gmail: { name: "Gmail", toolkit: "gmail" },
  google_calendar: { name: "Google Calendar", toolkit: "googlecalendar" },
  google_drive: { name: "Google Drive", toolkit: "googledrive" },
  google_docs: { name: "Google Docs", toolkit: "googledocs" },
  google_sheets: { name: "Google Sheets", toolkit: "googlesheets" },
  google_maps: { name: "Google Maps", toolkit: "google_maps" },
  github: { name: "GitHub", toolkit: "github" },
  linkedin: { name: "LinkedIn", toolkit: "linkedin" },
} as const;

export type ConnectorId = keyof typeof CONNECTORS;

const ALL_CONNECTOR_IDS = Object.keys(CONNECTORS) as ConnectorId[];
export const CONNECTOR_IDS = ALL_CONNECTOR_IDS.filter(
  (id) => GOOGLE_MAPS_ENABLED || id !== "google_maps",
) as [ConnectorId, ...ConnectorId[]];
