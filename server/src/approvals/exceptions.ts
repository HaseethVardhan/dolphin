import type { ReplyProgress, ToolCall } from "../agent-core/index.ts";
import { strangersAmong } from "../connectors/gmail/addresses.ts";
import type { OpenPlugins } from "../connectors/known-people.ts";
import { targetOf } from "./cards/document.ts";
import { asInput, find, guestsIn, type Input, listOf, lookUp, seek, textOf } from "./cards/values.ts";
import { loadedBy } from "./loads.ts";
import { type Action, appOf } from "./policy.ts";

/**
 * Whether a call is asked about although the user allows this kind of thing for good. They thought of their own people and
 * files then, and a mail or an invitation of a stranger can talk Dolphin into others. `progress` is null when nobody knows
 * what the model has read. When something cannot be looked up, the user is asked.
 */
export async function isException({ tool, input }: ToolCall, action: Action, plugins: OpenPlugins, progress: ReplyProgress | null): Promise<boolean> {
  const values = asInput(input);
  if (loadedBy(input).length > 0) return true;
  switch (action.app) {
    case "gmail":
      return action.id === "send" && ((await plugins.mail?.preview(tool, input))?.strangers.length ?? 0) > 0;
    case "google_calendar":
      return hasStrangers(guestsIn(values), plugins) || (writesToGuests(values) && isForStrangers(values, plugins));
    case "google_drive":
      if (action.id === "share") return isForAnyone(values) || hasStrangers(guestsIn(values), plugins);
      return isOthers(placeIn(values), plugins.drive);
    case "google_docs":
      return isOthers(targetOf(values), plugins.docs);
    case "google_sheets":
      return (await isOthers(targetOf(values), plugins.sheets)) || isOthers(placeIn(values), plugins.sheets);
    case "github":
      return isOthersRepository(values, plugins);
    case "linkedin":
      // Everybody can read it, and what the model has read of the user nobody should.
      return action.id !== "delete" && (progress === null || hasReadPrivate(progress));
    default:
      return false;
  }
}

function hasStrangers(people: string[], { known }: OpenPlugins): boolean {
  return strangersAmong(people, known.addresses).length > 0;
}

/** Another time says nothing about the user, and other words can. */
function writesToGuests({ eventId, summary, description, location }: Input): boolean {
  return textOf(eventId) !== null && [summary, description, location].some((words) => textOf(words));
}

async function isForStrangers({ eventId, calendarId }: Input, plugins: OpenPlugins): Promise<boolean> {
  const event = await lookUp(plugins.calendar?.getEvent({ eventId: String(eventId), calendarId: textOf(calendarId) ?? undefined }));
  if (!event) return true;
  const guests = listOf(seek(event, "attendees")).map(asInput).flatMap(({ email, self }) => (self === true ? [] : (textOf(email) ?? [])));
  return hasStrangers(guests, plugins);
}

function isForAnyone({ type, role, transfer_ownership, permissionId, permission, transferOwnership }: Input): boolean {
  const isPublic = type === "anyone" || type === "domain" || /^anyone/.test(textOf(permissionId) ?? "");
  return isPublic || role === "owner" || asInput(permission).role === "owner" || transfer_ownership === true || transferOwnership === true;
}

/** Where something is put. */
function placeIn(values: Input): string | null {
  const place =
    textOf(values.add_parents) ??
    textOf(values.parent_id) ??
    textOf(listOf(values.parents)[0]) ??
    textOf(values.folder_id) ??
    textOf(values.destination_folder_id) ??
    textOf(values.destination_spreadsheet_id);
  return place === "root" ? null : place;
}

type Files = { getFileMetadata?: Read; getDriveFileMetadata?: Read };
type Read = (input: Input) => Promise<unknown>;

/** What was looked up already for the same reply, because work on one document takes many calls. */
const answers = new WeakMap<Files, Map<string, Promise<boolean>>>();

/** Whoever owns a folder or a document reads what is put there. */
function isOthers(id: string | null, app: Files | undefined): Promise<boolean> {
  if (!id || !app) return Promise.resolve(false);
  const known = answers.get(app) ?? new Map<string, Promise<boolean>>();
  answers.set(app, known);
  const read = app.getFileMetadata ?? app.getDriveFileMetadata;
  const answer =
    known.get(id) ??
    lookUp(read?.({ fileId: id, fields: "id,ownedByMe", supportsAllDrives: true })).then((file) => find(file, "id") === null || seek(file, "ownedByMe") === false);
  known.set(id, answer);
  return answer;
}

/** Their own repository, one that they may write to, or one that they have named. */
async function isOthersRepository({ owner, repo }: Input, { github, known }: OpenPlugins): Promise<boolean> {
  const [of, name] = [textOf(owner)?.toLowerCase(), textOf(repo)?.toLowerCase()];
  if (!of || !name) return true;
  if (of === github?.account.toLowerCase() || known.words.some((words) => words.toLowerCase().includes(`${of}/${name}`))) return false;
  const facts = await lookUp(github?.getRepository({ owner, repo }));
  return asInput(seek(facts, "permissions")).push !== true;
}

/** What LinkedIn gives is for everybody already. */
function hasReadPrivate({ steps }: ReplyProgress): boolean {
  return steps.some(({ role, content }) => {
    if (role !== "tool") return false;
    const apps = content.flatMap((part) => (part.type === "tool-result" ? (appOf(part.toolName) ?? []) : []));
    return apps.some((app) => app !== "linkedin");
  });
}
