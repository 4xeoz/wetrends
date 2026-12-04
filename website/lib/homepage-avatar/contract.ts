export const AVATAR_SESSION_PATH = '/api/homepage-avatar/session/';
export const AVATAR_RESOURCES_PATH = '/api/homepage-avatar/resources/';
export const AVATAR_DESTINATION_PATH = '/api/homepage-avatar/destination/';
export const PUBLIC_RESOURCES_TOOL = 'find_public_resources';
export const MAX_RESOURCE_QUERY_LENGTH = 240;
export const MAX_RESOURCE_CANDIDATES = 6;
export const NO_RESOURCE_FACTS = 'No approved information was found for this question. Say what is missing and offer the existing WeTrends enquiry route if helpful.';
export const STALE_RESOURCE_RESULT = 'Discard this search result and continue with the current question.';
export const SESSION_TOKEN_LIFETIME_SECONDS = 120;
export const DEFAULT_CONNECTION_TIMEOUT_MS = 15_000;

export function avatarConnectionTimeoutMs(value: unknown): number {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 120_000
    ? parsed
    : DEFAULT_CONNECTION_TIMEOUT_MS;
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const EVENT_ID_PATTERN = /^[a-z0-9_:-]{1,128}$/i;

export type AvatarSession = {
  attemptId: string;
  sessionToken: string;
  expiresInSeconds: number;
  mode: 'live' | 'substitute';
};

export type AvatarPreview = { imageUrl: string; videoUrl?: string };

export type ResourceToolCall = {
  sessionId: string;
  toolCallId: string;
  correlationId: string;
  query: string;
  candidateResourceIds: string[];
};

export type ResourceCard = {
  sourceId: string;
  title: string;
  summary: string;
  pathname: string;
  image?: string;
};

export type ClipboardResourceCard = ResourceCard & { href: string };

export type ResourceResolution = {
  facts: string;
  cards: ClipboardResourceCard[];
  evidence: { sourceId: string; sourceRevision: string }[];
};
