import {
  asInput,
  type CardContext,
  type Description,
  type Facts,
  find,
  guestsIn,
  type Input,
  listOf,
  lookUp,
  NOT_FOUND,
  seek,
  textOf,
  warningsAbout,
} from "./values.ts";
import { whenOf } from "./when.ts";

const FOLDER = "application/vnd.google-apps.folder";

const ROLES: Record<string, string> = {
  reader: "View",
  commenter: "View and comment",
  writer: "Edit",
  fileOrganizer: "Edit and move",
  organizer: "Manage",
  owner: "Own it",
};

export async function describeFile(tool: string, input: Input, context: CardContext): Promise<Description> {
  if (tool.endsWith("_permission")) return describeSharing(input, context);
  const { plugins } = context;
  const placeId = textOf(input.parent_id) ?? textOf(input.add_parents) ?? textOf(listOf(input.parents)[0]);
  const [file, place] = await Promise.all([factsOf(textOf(input.file_id) ?? textOf(input.fileId) ?? textOf(input.target_id), plugins), placeOf(placeId, plugins)]);
  const newName = textOf(input.name) ?? textOf(input.file_name) ?? textOf(input.title);
  const isFolder = tool === "drive_create_folder" || input.mimeType === FOLDER || isAFolder(file);
  const starred = asInput(input.labels).starred ?? input.starred;
  return {
    details: [
      { label: isFolder ? "Folder" : "File", value: file ? nameOf(file) : newName },
      { label: "New name", value: file ? newName : null },
      { label: "Kind", value: file || isFolder ? null : (textOf(input.mimeType) ?? textOf(input.mime_type)) },
      { label: tool === "drive_move_file" ? "To folder" : "In folder", value: place.name },
      { label: "Star", value: starred === true ? "Yes" : starred === false ? "Taken off" : null },
      { label: "Description", value: textOf(input.description) },
    ],
    text: textOf(input.text_content),
    warnings: [place.warning],
    hint: isFolder && ["drive_trash_file", "drive_move_file"].includes(tool) ? "Everything in it goes along." : null,
  };
}

async function describeSharing(input: Input, { plugins, timeZone }: CardContext): Promise<Description> {
  const fileId = textOf(input.file_id) ?? textOf(input.fileId);
  const permissionId = textOf(input.permission_id) ?? textOf(input.permissionId);
  const [file, permissions] = await Promise.all([
    factsOf(fileId, plugins),
    permissionId && fileId ? lookUp(plugins.drive?.listPermissions({ fileId, fields: "permissions(id,emailAddress,displayName,domain,type,role)" })) : null,
  ]);
  const permission = listOf(seek(permissions, "permissions")).map(asInput).find(({ id }) => id === permissionId) ?? null;
  const type = textOf(input.type) ?? textOf(permission?.type) ?? (/^anyone/.test(permissionId ?? "") ? "anyone" : null);
  const role = textOf(input.role) ?? textOf(asInput(input.permission).role);
  const until = textOf(input.expiration_time) ?? textOf(asInput(input.permission).expirationTime);
  const domain = textOf(input.domain) ?? textOf(permission?.domain);
  const isFolder = isAFolder(file);
  const isGivenAway = input.transfer_ownership === true || input.transferOwnership === true || role === "owner";
  const isFound = input.allow_file_discovery === true;
  const isTaking = role === null && until === null && input.removeExpiration !== true;
  const who =
    type === "anyone"
      ? isFound ? "Anyone on the web" : "Anyone with the link"
      : type === "domain"
        ? `Anyone at ${domain ?? "the company"}`
        : (textOf(input.email_address) ?? find(permission, "emailAddress") ?? find(permission, "displayName") ?? "It could not be looked up");
  return {
    details: [
      { label: isFolder ? "Folder" : "File", value: file ? nameOf(file) : NOT_FOUND },
      { label: "With", value: who },
      { label: "They can", value: isTaking ? null : (ROLES[role ?? ""] ?? role) },
      { label: "Until", value: until ? whenOf(until, null, timeZone) : input.removeExpiration === true ? "Without an end" : null },
      { label: "They get", value: input.send_notification_email === false ? "No mail about it" : null },
    ],
    text: textOf(input.email_message),
    warnings: isTaking
      ? []
      : [
          isGivenAway && "It will belong to them, and not to you.",
          type === "anyone" && (isFound ? "Everyone can find and open it." : "Everyone who gets the link can open it."),
          type === "domain" && `Everybody at ${domain ?? "the company"} can open it.`,
          ...warningsAbout(guestsIn(input), plugins),
        ],
    hint: isFolder ? "This is for everything in it." : null,
  };
}

function factsOf(fileId: string | null, plugins: CardContext["plugins"]): Promise<Facts> | null {
  // An empty one was looked for and not found, and null was never asked about.
  return fileId ? lookUp(plugins.drive?.getFileMetadata({ fileId, fields: "id,name,mimeType", supportsAllDrives: true })).then((facts) => facts ?? {}) : null;
}

function nameOf(facts: Facts): string {
  return find(facts, "name") ?? NOT_FOUND;
}

function isAFolder(facts: Facts): boolean {
  return seek(facts, "mimeType") === FOLDER;
}

/** Where something goes. Whoever owns the folder gets to see what is in it. */
async function placeOf(id: string | null, { drive }: CardContext["plugins"]): Promise<{ name: string | null; warning: string | null }> {
  if (!id || id === "root") return { name: id && "My Drive", warning: null };
  const facts = await lookUp(drive?.getFileMetadata({ fileId: id, fields: PLACE_FIELDS, supportsAllDrives: true }));
  return { name: nameOf(facts), warning: ownerWarning(facts, "folder") };
}

export const PLACE_FIELDS = "id,name,mimeType,ownedByMe,owners(displayName,emailAddress)";

/** Null when it is their own, or when nobody says whose it is, as in a shared drive. */
export function ownerWarning(facts: Facts, what: string): string | null {
  if (seek(facts, "ownedByMe") !== false) return null;
  const owner = asInput(listOf(seek(facts, "owners"))[0]);
  const who = find(owner, "emailAddress") ?? find(owner, "displayName") ?? "somebody else";
  return `This ${what} belongs to ${who}, who can see what is put there.`;
}
