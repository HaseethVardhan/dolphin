import type { Message } from '@/lib/message';

export interface EmailCard {
  kind: 'email';
  to: string;
  from: string;
  body: string;
  status: 'pending' | 'approved' | 'declined';
}

export interface ToggleCard {
  kind: 'event' | 'routine';
  title: string;
  detail: string;
  isActive: boolean;
}

export type ResultCard = EmailCard | ToggleCard;

export interface AgentStep {
  id: string;
  label: string;
  status: 'running' | 'done' | 'failed';
}

export interface UserMessage {
  id: string;
  role: 'user';
  text: string;
}

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  status: 'working' | 'finished' | 'stopped' | 'failed';
  steps: AgentStep[];
  text: string;
  card: ResultCard | null;
  error: Message | null;
}

export type ChatMessage = UserMessage | AssistantMessage;

export interface HistoryMessage {
  role: ChatMessage['role'];
  content: string;
}

export type ChatEvent =
  | { type: 'step-started'; id: string; label: string }
  | { type: 'step-ended'; id: string; label: string; status: 'done' | 'failed' }
  | { type: 'text'; text: string }
  | { type: 'card'; card: ResultCard }
  | { type: 'finished' }
  | { type: 'failed'; message: Message };
