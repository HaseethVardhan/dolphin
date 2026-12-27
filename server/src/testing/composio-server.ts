import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { listen } from "./model-server.ts";

interface Account {
  id: string;
  user_id: string;
  status: string;
  callback: string;
}

export interface FakeMail {
  messageId: string;
  threadId: string;
  sender: string;
  to: string;
  subject: string;
  messageText: string;
  messageTimestamp: string;
  labelIds: string[];
  attachmentList?: { filename: string }[];
  payload?: { headers: { name: string; value: string }[] };
}

export interface ToolRequest {
  tool: string;
  version: string;
  user_id: string;
  connected_account_id: string;
  arguments: Record<string, unknown>;
}

const NOT_FOUND = { error: { message: "Not found", code: 1, slug: "x", status: 404, request_id: "r" } };

export const TO_RAVI = [{ name: "To", value: "ravi@example.com" }];

type Answer = (request: ToolRequest, response: ServerResponse) => boolean | undefined;

/**
 * Stands in for Composio and the Gmail behind it. Its answers have the shape that the real ones have in the
 * version that we use. `/agree/<account>` is the page where the user agrees.
 */
export async function startComposio(address = "asha@gmail.com") {
  const accounts = new Map<string, Account>();
  const requests: ToolRequest[] = [];
  const mails: FakeMail[] = [];
  /** What proves that a user agreed, and to which account. */
  const proofs = new Map<string, string>();
  const state = {
    address,
    proofs,
    draftHeaders: TO_RAVI as typeof TO_RAVI | undefined,
    answer: undefined as Answer | undefined,
    downloadBytes: Buffer.from("Hello from Google Drive"),
    downloadContentLength: undefined as number | undefined,
    downloadMime: "text/plain",
    downloadName: "note.txt",
    mails,
    accounts,
    requests,
    /** Those that were taken off the list at Google or GitHub too. */
    revoked: [] as string[],
    /** Nothing gets through to it. */
    isAway: false,
    url: "",
    stop: () => {},
  };

  const run = (request: ToolRequest): unknown => {
    const { tool, arguments: input } = request;
    const inThread = mails.filter(({ threadId }) => threadId === input.thread_id);
    switch (tool) {
      case "GMAIL_GET_PROFILE":
        return { emailAddress: state.address, historyId: "1", messagesTotal: mails.length, threadsTotal: 1 };
      case "GMAIL_FETCH_EMAILS": {
        const [, sentTo] = /^in:sent to:"(.*)"$/.exec(String(input.query)) ?? [];
        const sent = mails.filter(({ sender, to }) => sentTo && sender.includes(state.address) && to.includes(sentTo));
        if (sentTo) return { messages: sent, nextPageToken: "" };
        return { messages: mails.slice(0, Number(input.max_results)), nextPageToken: "", resultSizeEstimate: mails.length };
      }
      case "GMAIL_FETCH_MESSAGE_BY_THREAD_ID":
        return { messages: inThread, threadId: input.thread_id };
      case "GMAIL_LIST_LABELS":
        return { labels: [{ id: "INBOX", name: "INBOX", type: "system" }, { id: "TRASH", name: "TRASH", type: "system" }, { id: "Label_7", name: "Bills", type: "user" }] };
      case "GMAIL_CREATE_EMAIL_DRAFT":
      case "GMAIL_UPDATE_DRAFT":
        return { id: "draft-1", message: { id: "m-draft", threadId: "t-draft" } };
      case "GMAIL_GET_DRAFT":
        return { id: input.draft_id, message: { to: "ravi@example.com", subject: "Hello", messageText: "Hi", payload: state.draftHeaders && { headers: state.draftHeaders } } };
      case "GMAIL_MODIFY_THREAD_LABELS":
        return { success: true };
      case "GOOGLECALENDAR_GET_CALENDAR":
        return {
          display_url: "https://calendar.google.com",
          calendar_data: {
            kind: "calendar#calendar",
            etag: '"cal-etag"',
            id: input.calendar_id === "primary" || !input.calendar_id ? state.address : String(input.calendar_id),
            summary: "Primary",
            timeZone: "Asia/Kolkata",
          },
        };
      case "GOOGLECALENDAR_LIST_CALENDARS":
        return {
          display_url: "https://calendar.google.com",
          calendars: [{ id: state.address, summary: "Primary", primary: true, accessRole: "owner" }],
        };
      case "GOOGLECALENDAR_EVENTS_LIST":
      case "GOOGLECALENDAR_EVENTS_INSTANCES":
        return {
          kind: "calendar#events",
          etag: '"list-etag"',
          summary: "Primary",
          timeZone: "Asia/Kolkata",
          items: [{ id: "evt-1", summary: "Standup", start: { dateTime: "2026-12-27T09:00:00+05:30" } }],
        };
      case "GOOGLECALENDAR_EVENTS_LIST_ALL_CALENDARS":
        return {
          events: [{ id: "evt-1", calendarId: state.address, summary: "Standup" }],
          summary_view: [{ id: "evt-1", summary: "Standup" }],
          bounded_outcome: false,
          calendars_queried: [state.address],
          errors_by_calendar: {},
        };
      case "GOOGLECALENDAR_FIND_EVENT":
        return {
          kind: "calendar#events",
          etag: '"find-etag"',
          items: [{ id: "evt-1", summary: "Dentist" }],
          event_data: { event_data: [{ id: "evt-1", summary: "Dentist" }] },
        };
      case "GOOGLECALENDAR_EVENTS_GET":
      case "GOOGLECALENDAR_PATCH_EVENT":
        return {
          kind: "calendar#event",
          etag: '"evt-etag"',
          id: String(input.event_id ?? "evt-1"),
          summary: String(input.summary ?? "Standup"),
          display_url: "https://calendar.google.com/event?eid=1",
        };
      case "GOOGLECALENDAR_CREATE_EVENT":
        return {
          display_url: "https://calendar.google.com/event?eid=2",
          composio_execution_message: "created",
          response_data: { id: `evt-${requests.length}`, summary: input.summary ?? "New event" },
        };
      case "GOOGLECALENDAR_QUICK_ADD":
      case "GOOGLECALENDAR_REMOVE_ATTENDEE":
        return {
          display_url: "https://calendar.google.com/event?eid=3",
          event: { id: String(input.event_id ?? `evt-${requests.length}`), summary: input.text ?? "Quick event" },
        };
      case "GOOGLECALENDAR_UPDATE_EVENT":
      case "GOOGLECALENDAR_EVENTS_MOVE":
        return {
          response_data: { id: String(input.event_id ?? "evt-1"), summary: input.summary ?? "Updated" },
        };
      case "GOOGLECALENDAR_DELETE_EVENT":
        return { display_url: "https://calendar.google.com", response_data: { deleted: true } };
      case "GOOGLECALENDAR_FREE_BUSY_QUERY":
        return {
          kind: "calendar#freeBusy",
          timeMin: input.timeMin,
          timeMax: input.timeMax,
          calendars: { primary: { busy: [{ start: "2026-12-27T09:00:00Z", end: "2026-12-27T09:30:00Z" }] } },
        };
      case "GOOGLECALENDAR_FIND_FREE_SLOTS":
        return {
          kind: "calendar#freeBusy",
          timeMax: input.time_max,
          timeMin: input.time_min,
          calendars: { primary: { free: [{ start: "2026-12-27T10:00:00Z", end: "2026-12-27T12:00:00Z" }] } },
        };
      case "GOOGLECALENDAR_CREATE_CALENDAR":
        return {
          kind: "calendar#calendar",
          etag: '"new-cal"',
          id: `cal-${requests.length}@group.calendar.google.com`,
          summary: input.summary,
          timeZone: input.timezone ?? "Asia/Kolkata",
        };
      case "GOOGLECALENDAR_PATCH_CALENDAR":
        return {
          display_url: "https://calendar.google.com",
          response_data: { id: input.calendar_id, summary: input.summary ?? "Renamed" },
        };
      case "GOOGLECALENDAR_CALENDARS_DELETE":
        return { message: "Calendar deleted" };
      case "GOOGLEDRIVE_GET_ABOUT":
        return { kind: "drive#about", user: { emailAddress: state.address, displayName: "Asha" } };
      case "GOOGLEDRIVE_FIND_FILE":
        return { files: [{ id: "file-1", name: "Budget.xlsx", mimeType: "application/vnd.google-apps.spreadsheet" }] };
      case "GOOGLEDRIVE_FIND_FOLDER":
        return { folders: [{ id: "folder-1", name: "Work" }] };
      case "GOOGLEDRIVE_GET_FILE_METADATA":
        return { id: input.fileId, name: "Budget.xlsx", mimeType: "application/vnd.google-apps.spreadsheet" };
      case "GOOGLEDRIVE_DOWNLOAD_FILE":
        return {
          id: input.fileId,
          kind: "drive#file",
          name: state.downloadName,
          mimeType: state.downloadMime,
          display_url: "https://drive.google.com/file/d/file-1",
          downloaded_file_content: {
            name: state.downloadName,
            mimetype: state.downloadMime,
            s3url: `${state.url}/download/${encodeURIComponent(state.downloadName)}`,
          },
        };
      case "GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE":
        return {
          file_id: input.fileId,
          display_url: "https://drive.google.com/file/d/file-1",
          link_label: "Open",
          export_mime_type: input.mimeType,
          size_bytes: state.downloadContentLength ?? state.downloadBytes.length,
          file: {
            name: state.downloadName,
            mimetype: String(input.mimeType ?? state.downloadMime),
            s3url: `${state.url}/download/${encodeURIComponent(state.downloadName)}`,
          },
        };
      case "GOOGLEDRIVE_CREATE_FILE":
      case "GOOGLEDRIVE_CREATE_FILE_FROM_TEXT":
      case "GOOGLEDRIVE_CREATE_FOLDER":
      case "GOOGLEDRIVE_UPLOAD_FILE":
      case "GOOGLEDRIVE_COPY_FILE_ADVANCED":
      case "GOOGLEDRIVE_CREATE_SHORTCUT_TO_FILE":
        return { id: `file-${requests.length}`, name: input.name ?? input.file_name ?? "New file" };
      case "GOOGLEDRIVE_LIST_PERMISSIONS":
        return { permissions: [{ id: "perm-1", role: "owner", type: "user", emailAddress: state.address }] };
      case "GOOGLEDOCS_SEARCH_DOCUMENTS":
        return { documents: [{ id: "doc-1", name: "Notes" }] };
      case "GOOGLEDOCS_CREATE_DOCUMENT":
      case "GOOGLEDOCS_CREATE_DOCUMENT_MARKDOWN":
      case "GOOGLEDOCS_COPY_DOCUMENT":
        return { documentId: `doc-${requests.length}`, title: input.title ?? "Doc" };
      case "GOOGLEDOCS_EXPORT_DOCUMENT_AS_PDF":
        return {
          file_id: input.file_id,
          mime_type: "application/pdf",
          size_bytes: state.downloadContentLength ?? state.downloadBytes.length,
          display_url: "https://docs.google.com/document/d/doc-1",
          download_url: {
            name: state.downloadName,
            mimetype: "application/pdf",
            s3url: `${state.url}/download/${encodeURIComponent(state.downloadName)}`,
          },
        };
      case "GOOGLEDOCS_GET_DOCUMENT_BY_ID":
        return { documentId: input.id, body: { content: [{ startIndex: 1, paragraph: { elements: [{ startIndex: 1, endIndex: 7, textRun: { content: "Hello\n" } }] } }] } };
      case "GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT":
        return { text: "Hello from Doc" };
      case "GOOGLESHEETS_SEARCH_SPREADSHEETS":
        return { spreadsheets: [{ id: "sheet-1", name: "Budget" }] };
      case "GOOGLESHEETS_CREATE_GOOGLE_SHEET1":
        return { spreadsheetId: `sheet-${requests.length}`, title: input.title ?? "Sheet" };
      case "GOOGLESHEETS_VALUES_GET":
        return { range: input.range, values: [["Item", "Cost"], ["Tea", "50"]] };
      case "GOOGLESHEETS_EXPORT_DRIVE_FILE":
      case "GOOGLESHEETS_EXPORT_SHEET_AS_PDF":
        return {
          file: {
            name: state.downloadName,
            mimetype: String(input.mime_type ?? "application/pdf"),
            s3url: `${state.url}/download/${encodeURIComponent(state.downloadName)}`,
          },
        };
      case "GOOGLE_MAPS_TEXT_SEARCH":
        return {
          places: [
            {
              id: "ChIJ_biryani_1",
              displayName: { text: "Paradise Biryani" },
              formattedAddress: "VIP Road, Visakhapatnam, Andhra Pradesh",
              location: { latitude: 17.7211, longitude: 83.3141 },
              rating: 4.5,
              userRatingCount: 12450,
              businessStatus: "OPERATIONAL",
              googleMapsUri: "https://maps.google.com/?cid=123",
              regularOpeningHours: {
                openNow: true,
                weekdayDescriptions: ["Monday: 11:00 AM – 11:00 PM"],
                periods: [{ open: { day: 1, hour: 11, minute: 0 } }],
              },
              photos: [
                { name: "places/ChIJ_biryani_1/photos/photo_abc123", widthPx: 4032, heightPx: 3024, authorAttributions: [{ displayName: "A" }] },
                { name: "places/ChIJ_biryani_1/photos/photo_2", widthPx: 4032, heightPx: 3024, authorAttributions: [{ displayName: "B" }] },
              ],
            },
          ],
        };
      case "GOOGLE_MAPS_NEARBY_SEARCH":
        return {
          places: [
            {
              id: "ChIJ_cafe_1",
              displayName: { text: "Bean Board" },
              formattedAddress: "Beach Road, Visakhapatnam",
              location: { latitude: 17.7143, longitude: 83.3237 },
              rating: 4.4,
              userRatingCount: 820,
              googleMapsUri: "https://maps.google.com/?cid=456",
            },
          ],
        };
      case "GOOGLE_MAPS_GET_PLACE_DETAILS":
        return {
          id: String(input.name ?? "ChIJ_biryani_1").replace(/^places\//, ""),
          displayName: { text: "Paradise Biryani" },
          formattedAddress: "VIP Road, Visakhapatnam, Andhra Pradesh",
          nationalPhoneNumber: "0891 271 2345",
          websiteUri: "https://paradise.example",
          rating: 4.5,
          userRatingCount: 12450,
          location: { latitude: 17.7211, longitude: 83.3141 },
          googleMapsUri: "https://maps.google.com/?cid=123",
          regularOpeningHours: { weekdayDescriptions: ["Monday: 11:00 AM – 11:00 PM"] },
          reviews: [{ rating: 5, text: { text: "Great biryani" } }],
          photos: [{ name: "places/ChIJ_biryani_1/photos/photo_abc123" }],
        };
      case "GOOGLE_MAPS_GET_ROUTE":
        return {
          response_data: {
            routes: [
              {
                distanceMeters: 6400,
                duration: "1140s",
                localizedValues: {
                  distance: { text: "6.4 km" },
                  duration: { text: "19 mins" },
                },
              },
            ],
          },
        };
      case "GOOGLE_MAPS_COMPUTE_ROUTE_MATRIX":
        return {
          matrix: [
            { originIndex: 0, destinationIndex: 0, distanceMeters: 6400, duration: "1140s", status: {}, condition: "ROUTE_EXISTS" },
            { originIndex: 0, destinationIndex: 1, distanceMeters: 12500, duration: "1920s", status: {}, condition: "ROUTE_EXISTS" },
          ],
        };
      case "GOOGLE_MAPS_GEOCODE_ADDRESS_WITH_QUERY":
        return {
          results: [
            {
              place_id: "ChIJ_vizag",
              formatted_address: "Visakhapatnam, Andhra Pradesh, India",
              geometry: { location: { lat: 17.6868, lng: 83.2185 } },
            },
          ],
        };
      case "GOOGLE_MAPS_GEOCODE_LOCATION":
        return {
          results: [
            {
              place_id: "ChIJ_rkbeach",
              formatted_address: "RK Beach Rd, Visakhapatnam, Andhra Pradesh, India",
              geometry: { location: { lat: Number(input.latitude), lng: Number(input.longitude) } },
            },
          ],
        };
      case "GOOGLE_MAPS_PLACE_PHOTO":
        return {
          content:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
        };
      case "GITHUB_GET_THE_AUTHENTICATED_USER":
        return { login: "octoasha", email: state.address, name: "Asha" };
      case "GITHUB_FIND_REPOSITORIES":
        return { total_count: 1, items: [{ id: 1, full_name: "octoasha/dolphin" }] };
      case "GITHUB_LIST_REPOSITORIES_FOR_THE_AUTHENTICATED_USER":
        return { repositories: [{ id: 1, full_name: "octoasha/dolphin", private: true }] };
      case "GITHUB_GET_A_REPOSITORY":
        return { id: 1, full_name: `${input.owner}/${input.repo}`, default_branch: "main" };
      case "GITHUB_GET_A_REPOSITORY_README":
        return {
          name: "README.md",
          encoding: "base64",
          content: Buffer.from("# Dolphin\nHello GitHub!").toString("base64"),
        };
      case "GITHUB_GET_REPOSITORY_CONTENT":
        return {
          content: {
            type: "file",
            name: String(input.path),
            path: String(input.path),
            encoding: "base64",
            content: Buffer.from("console.log('hi');").toString("base64"),
          },
        };
      case "GITHUB_GET_A_TREE":
        return { sha: input.tree_sha, tree: [{ path: "README.md", type: "blob" }], truncated: false };
      case "GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS":
        return { content: { path: input.path, sha: "abc123" }, commit: { sha: "def456", message: input.message } };
      case "GITHUB_LIST_COMMITS":
        return { commits: [{ sha: "def456", commit: { message: "Initial commit" } }] };
      case "GITHUB_GET_A_COMMIT":
        return { sha: input.ref, commit: { message: "Initial commit" } };
      case "GITHUB_CREATE_AN_ISSUE":
        return { id: 101, number: 42, title: input.title, state: "open" };
      case "GITHUB_GET_AN_ISSUE":
        return { id: 101, number: input.issue_number, title: "Bug", state: "open" };
      case "GITHUB_UPDATE_AN_ISSUE":
        return { id: 101, number: input.issue_number, title: input.title ?? "Bug", state: input.state ?? "open" };
      case "GITHUB_CREATE_AN_ISSUE_COMMENT":
        return { id: 202, body: input.body };
      case "GITHUB_LIST_PULL_REQUESTS":
        return { pull_requests: [{ number: 7, title: "Add feature", state: "open" }] };
      case "GITHUB_GET_A_PULL_REQUEST":
        return { id: 301, number: input.pull_number, title: "Add feature", state: "open" };
      case "GITHUB_CREATE_A_PULL_REQUEST":
        return { id: 302, number: 8, title: input.title ?? "PR", state: "open" };
      case "GITHUB_CREATE_A_REVIEW_FOR_A_PULL_REQUEST":
        return { id: 401, state: input.event ?? "PENDING" };
      case "GITHUB_MERGE_A_PULL_REQUEST":
        return { merged: true, sha: "merge123", message: "Pull Request successfully merged" };
      case "GITHUB_CREATE_A_WORKFLOW_DISPATCH_EVENT":
        return { dispatched: true };
      case "GITHUB_LIST_WORKFLOW_RUNS_FOR_A_REPOSITORY":
      case "GITHUB_LIST_WORKFLOW_RUNS_FOR_A_WORKFLOW":
        return { total_count: 1, workflow_runs: [{ id: 501, name: "CI", status: "completed", conclusion: "success" }] };
      case "GITHUB_GET_A_WORKFLOW_RUN":
        return { id: input.run_id, name: "CI", status: "completed", conclusion: "failure" };
      case "GITHUB_GET_WORKFLOW_RUN_JOB":
        return { id: input.job_id, name: "test", status: "completed", conclusion: "failure" };
      case "GITHUB_DOWNLOAD_JOB_LOGS_FOR_A_WORKFLOW_RUN":
        return { details: `${"x".repeat(20_000)}\nERROR: test failed` };
      case "GITHUB_CANCEL_WORKFLOW_RUN":
        return { message: "Cancellation requested" };
      case "GITHUB_RE_RUN_A_WORKFLOW":
      case "GITHUB_RE_RUN_FAILED_JOBS_FROM_A_WORKFLOW_RUN":
      case "GITHUB_RE_RUN_A_JOB_FROM_A_WORKFLOW_RUN":
        return { message: "Rerun requested" };
      case "GITHUB_LIST_WORKFLOW_RUN_ARTIFACTS":
        return { total_count: 1, artifacts: [{ id: 601, name: "build-output", size_in_bytes: 1024 }] };
      case "GITHUB_DOWNLOAD_AN_ARTIFACT":
        return {
          artifact_name: "build-output",
          size_bytes: 1024,
          artifact_file: {
            name: "build-output.zip",
            mimetype: "application/zip",
            s3url: `${state.url}/download/build-output.zip`,
          },
        };
      case "LINKEDIN_WHO_AM_I":
        return { display_name: "Asha Rao", data: { sub: "person123", name: "Asha Rao", email: state.address } };
      case "LINKEDIN_GET_MY_INFO":
        return { id: "person123", localizedFirstName: "Asha", localizedLastName: "Rao" };
      case "LINKEDIN_GET_PERSON":
        return { id: input.person_id, localizedFirstName: "Ravi", localizedLastName: "Kumar" };
      case "LINKEDIN_GET_COMPANY_INFO":
        return { elements: [{ organizationalTarget: "urn:li:organization:987654", role: input.role ?? "ADMINISTRATOR" }] };
      case "LINKEDIN_CREATE_LINKED_IN_POST":
        return { id: "urn:li:share:7001", commentary: input.commentary };
      case "LINKEDIN_CREATE_ARTICLE_OR_URL_SHARE":
        return { id: "urn:li:share:7002" };
      case "LINKEDIN_CREATE_VIDEO_POST":
        return {
          author: "urn:li:person:person123",
          status: "PUBLISHED",
          post_id: "urn:li:ugcPost:7003",
          video_urn: input.video_urn,
        };
      case "LINKEDIN_UPLOAD_IMAGE":
        return { image_urn: "urn:li:image:img123" };
      case "LINKEDIN_UPLOAD_VIDEO":
        return { video_urn: "urn:li:video:vid123" };
      case "LINKEDIN_UPLOAD_DOCUMENT":
        return { document_urn: "urn:li:document:doc123" };
      case "LINKEDIN_CREATE_COMMENT_ON_POST":
        return { id: "comment-1", object: input.object, message: input.message };
      case "LINKEDIN_DELETE_COMMENT":
        return { deleted: true, comment_id: input.comment_id };
      case "LINKEDIN_DELETE_LINKED_IN_POST":
        return { deleted: true, share_id: input.share_id };
      case "LINKEDIN_GET_POST_CONTENT":
        return { id: input.post_id, commentary: "Hello LinkedIn!" };
      case "LINKEDIN_LIST_REACTIONS":
        return { elements: [{ reactionType: "LIKE" }] };
      case "LINKEDIN_GET_SHARE_STATS":
        return { elements: [{ totalShareStatistics: { impressionCount: 1200, likeCount: 45 } }] };
      case "LINKEDIN_GET_NETWORK_SIZE":
        return { firstDegreeSize: 5400 };
      case "LINKEDIN_GET_ORG_PAGE_STATS":
        return { elements: [{ totalPageStatistics: { views: { allPageViews: { pageViews: 320 } } } }] };
      default:
        return { id: `sent-${requests.length}`, threadId: "t-sent" };
    }
  };

  const server = await listen(async (incoming: IncomingMessage, response) => {
    let body = "";
    for await (const chunk of incoming) body += chunk;
    const input = body ? JSON.parse(body) : {};
    const { pathname } = new URL(incoming.url ?? "/", state.url);
    const [, kind, id, action] = /^\/(?:api\/v[\d.]+\/)?([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/.exec(pathname) ?? [];
    const send = (value: object, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };

    if (state.isAway) return send({}, 503);
    if (kind === "download") {
      if (state.downloadContentLength !== undefined) {
        response.writeHead(200, {
          "content-type": state.downloadMime,
          "content-length": String(state.downloadContentLength),
        });
        return response.end();
      }
      response.writeHead(200, {
        "content-type": state.downloadMime,
        "content-length": String(state.downloadBytes.length),
      });
      return response.end(state.downloadBytes);
    }
    if (kind === "agree" && id) {
      const account = accounts.get(id);
      if (!account) return send({}, 404);
      account.status = "ACTIVE";
      response.writeHead(302, { location: `${account.callback}&status=success&connected_account_id=${id}` });
      return response.end();
    }
    if (kind === "auth_configs") {
      const toolkit = new URL(incoming.url ?? "/", state.url).searchParams.get("toolkit_slug") ?? "gmail";
      const config = { id: `ac_${toolkit}`, uuid: "1", name: toolkit, type: "default", status: "ENABLED", is_composio_managed: true, auth_scheme: "OAUTH2", credentials: {}, managed_app_id: "app", no_of_connections: 0, toolkit: { slug: toolkit, logo: "" }, restrict_to_following_tools: [], expected_input_fields: [] };
      return send({ items: [config], next_cursor: null, total_pages: 1, current_page: 1, total_items: 1 });
    }
    if (kind === "connected_accounts") {
      if (id === "link") {
        const accountId = `ca_${randomUUID()}`;
        accounts.set(accountId, { id: accountId, user_id: input.user_id, status: "INITIATED", callback: input.callback_url });
        return send({ link_token: "lk", redirect_url: `${state.url}/agree/${accountId}`, expires_at: "", connected_account_id: accountId }, 201);
      }
      if (id === "complete_auth") {
        const accountId = proofs.get(input.session_uri);
        // It is good for one time, and only for who began.
        if (!accountId || accounts.get(accountId)?.user_id !== input.user_id) return send(NOT_FOUND, 404);
        proofs.delete(input.session_uri);
        return send({ connected_account_id: accountId, toolkit_slug: "gmail" });
      }
      if (!id) return send({ items: [], next_cursor: null, total_pages: 1, current_page: 1, total_items: 0 });
      const account = accounts.get(id);
      if (!account) return send(NOT_FOUND, 404);
      if (incoming.method === "DELETE") accounts.delete(id);
      if (action === "revoke") state.revoked.push(id);
      if (action === "revoke") return send({ revoked_tokens: [], connected_account: { id, status: "REVOKED" } });
      if (incoming.method === "DELETE") return send({ success: true });
      return send({
        id, user_id: account.user_id, status: account.status, status_reason: null, is_disabled: false,
        toolkit: { slug: "gmail" }, auth_config: { id: "ac_test", auth_scheme: "OAUTH2", is_composio_managed: true, is_disabled: false },
        created_at: "2026-12-26T00:00:00Z", updated_at: "2026-12-26T00:00:00Z", data: {}, params: {}, state: { authScheme: "OAUTH2", val: { status: account.status, access_token: "REDACTED" } }, test_request_endpoint: "",
      });
    }
    if (kind === "tools" && id === "execute" && action) {
      const request = { ...input, tool: action } as ToolRequest;
      requests.push(request);
      if (state.answer?.(request, response)) return;
      return send({ data: run(request), successful: true, error: null, log_id: "log" });
    }
    if (kind === "tools" && id) {
      return send({ slug: id, name: id, description: "", toolkit: { slug: "gmail", name: "Gmail", logo: "" }, version: "20261216_01", available_versions: ["20261216_01"], input_parameters: { type: "object", properties: {} }, output_parameters: { type: "object", properties: {} }, tags: [], scopes: [], no_auth: false, is_deprecated: false });
    }
    return send({ error: { message: `No ${pathname}`, code: 1, slug: "x", status: 404, request_id: "r" } }, 404);
  });
  Object.assign(state, { url: server.url, stop: server.stop });
  process.env.COMPOSIO_BASE_URL = server.url;
  process.env.COMPOSIO_API_KEY = "test-key";
  delete process.env.COMPOSIO_GMAIL_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLEDRIVE_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLEDOCS_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLESHEETS_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GOOGLE_MAPS_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_GITHUB_AUTH_CONFIG_ID;
  delete process.env.COMPOSIO_LINKEDIN_AUTH_CONFIG_ID;
  return state;
}
