import type { ConnectorId } from '@/lib/connectors/api';
import type { Message } from '@/lib/message';

/** Something Dolphin did, in words. */
export interface AgentStep {
  id: string;
  label: string;
  /** `waiting`: the user has to approve it first. `declined`: they did not, so it was not done. */
  status: 'running' | 'done' | 'failed' | 'waiting' | 'declined';
}

export interface ToolStep {
  id: string;
  tool: string;
  status: AgentStep['status'];
  /** What it was about, such as the place whose time was checked. */
  subject: string | null;
  /** How much of the reply's text was there before it. */
  at: number;
}

/** Something that Dolphin wants to do in an app of the user, and what they said to it. */
export interface Approval {
  id: string;
  tool: string;
  subject: string | null;
  app: { id: ConnectorId; name: string; account: string };
  /** `cancelled`: the user went on with something else. `expired`: they did not answer for a day. */
  status: 'pending' | 'approved' | 'declined' | 'expired' | 'cancelled';
  /** They do not want to be asked about this kind of thing again. */
  isAlways: boolean;
  /** How it went, once it is approved. */
  outcome: 'running' | 'done' | 'failed' | null;
  /** `unknown`: the app did not answer, so nobody knows whether it was done. `partly`: some of it did not work. */
  remark?: 'unknown' | 'partly';
  /** How much of the reply's text was there before it. */
  at: number;
  /** Only while it is pending. */
  card: ApprovalCard | null;
  /** What "always" allows, such as "Send mail". Null when it cannot be allowed for good. */
  scope: string | null;
}

export interface ApprovalCard {
  /** A question, such as "Send this mail?". */
  title: string;
  details: { label: string; value: string }[];
  /** All of what will be written. */
  text: string | null;
  hint: string | null;
  isWarning: boolean;
  /** It takes something away, or cannot be taken back. */
  isRisky: boolean;
  /** What the button says then, such as "Delete". */
  yes?: string | null;
}

export type Decision = 'approve' | 'always' | 'decline';

/** What the user says is wrong with a reply. */
export type ReportReason = 'untrue' | 'harmful' | 'wrong_action' | 'other';

/** `waiting`: one of its approvals is pending. */
export type ReplyStatus = 'working' | 'paused' | 'waiting' | 'finished' | 'stopped' | 'failed';

export type ReplyFailure =
  | 'busy'
  | 'unavailable'
  | 'empty'
  | 'refused'
  | 'interrupted'
  | 'internal';

export type FileKind = 'image' | 'pdf' | 'document' | 'spreadsheet' | 'slides' | 'text';

/** A file that belongs to a message. What is in it stays on the server. */
export interface Attachment {
  id: string;
  name: string;
  kind: FileKind;
  /** In bytes. */
  size: number;
  /** Only for pictures, so that there is room for one before it has loaded. */
  width: number | null;
  height: number | null;
}

export interface UserMessage {
  id: string;
  role: 'user';
  text: string;
  createdAt: string;
  /**
   * Set until the server has the message. `failed`: it did not get there. `refused`: the server does not take it as it is.
   */
  delivery?: 'sending' | 'failed' | 'refused';
  /** Why it is refused. */
  problem?: Message;
  attachments?: Attachment[];
  /** Only for a voice call, which has no text. */
  call?: { seconds: number; isLive: boolean };
}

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

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  status: ReplyStatus;
  steps: ToolStep[];
  /** What Dolphin has asked the user about, in the order that it did. */
  approvals?: Approval[];
  text: string;
  failure: ReplyFailure | null;
  /** The model could not be reached, and the server is about to ask it again. */
  isRetrying: boolean;
  createdAt: string;
  /** A reminder, or what a call has put here. Nobody asked for it, so there is no other answer to it. */
  cameByItself?: true;
  places?: PlacePreview[];
  route?: RoutePreview;
}

export type ChatMessage = UserMessage | AssistantMessage;

/** Longer work that goes on while the user chats. Its answer comes by itself, as a message. */
export interface Work {
  id: string;
  /** What Dolphin is doing, in words. */
  title: string;
}

export interface WorkNews {
  work: Work[];
  /** The newest message on the server. One that we do not have has come by itself. */
  latestId: string | null;
  /** The reply that waits for the user to approve something. */
  waitingId: string | null;
}

export interface ChatPage {
  messages: ChatMessage[];
  /** Where the next older page starts, or null at the start of the chat. */
  nextBefore: number | null;
}

/** `reply` replaces what we have of a reply, and `text` goes after it. */
export type ReplyEvent =
  | { type: 'reply'; reply: AssistantMessage }
  | { type: 'text'; text: string };
