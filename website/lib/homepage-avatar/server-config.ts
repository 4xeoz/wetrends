import 'server-only';

import { UUID_PATTERN } from './contract';
import { initialResource } from './initial-resource';

type ProviderScope = {
  apiKey: string;
  apiKeyId: string;
  organizationId: string;
  personaId: string;
  knowledgeGroupId: string;
  documentId: string;
  sourceRevision: string;
};

const PROVIDER_NAMESPACE_PATTERN = /^[a-z0-9_-]{1,128}$/i;

export type AvatarConfig = ProviderScope & {
  origin: URL;
  mode: 'live' | 'substitute';
};

function controlledOrigin(value: string | undefined) {
  if (!value || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(value)) return null;
  try {
    const origin = new URL(value);
    return origin.origin === value ? origin : null;
  } catch {
    return null;
  }
}

const substituteScope = {
  apiKey: 'substitute-only-authorization',
  apiKeyId: 'aaaaaaaa-0000-4000-8000-000000000001',
  organizationId: 'aaaaaaaa-0000-4000-8000-000000000002',
  personaId: 'aaaaaaaa-0000-4000-8000-000000000003',
  knowledgeGroupId: 'aaaaaaaa-0000-4000-8000-000000000004',
  documentId: 'aaaaaaaa-0000-4000-8000-000000000005',
};

export function getAvatarConfig(): AvatarConfig | null {
  const origin = controlledOrigin(process.env.HOMEPAGE_AVATAR_ORIGIN);
  if (!origin) return null;

  const mode = process.env.HOMEPAGE_AVATAR_MODE;
  if (mode === 'substitute') {
    return { origin, mode, ...substituteScope, sourceRevision: initialResource.revision };
  }

  if (mode !== 'live' || process.env.HOMEPAGE_AVATAR_LIVE_GATE !== 'approved-single-attempt') return null;

  const apiKey = process.env.ANAM_API_KEY;
  const apiKeyId = process.env.HOMEPAGE_AVATAR_ANAM_KEY_ID ?? '';
  const organizationId = process.env.HOMEPAGE_AVATAR_ANAM_ORGANIZATION_ID ?? '';
  const personaId = process.env.HOMEPAGE_AVATAR_ANAM_PERSONA_ID ?? '';
  const knowledgeGroupId = process.env.HOMEPAGE_AVATAR_ANAM_KNOWLEDGE_GROUP_ID ?? '';
  const documentId = process.env.HOMEPAGE_AVATAR_ANAM_DOCUMENT_ID ?? '';
  const sourceRevision = process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_REVISION;
  if (!apiKey || sourceRevision !== initialResource.revision) return null;
  if (![apiKeyId, personaId, documentId].every((id) => UUID_PATTERN.test(id))) return null;
  if (![organizationId, knowledgeGroupId].every((id) => PROVIDER_NAMESPACE_PATTERN.test(id))) return null;

  return { origin, mode, apiKey, apiKeyId, organizationId, personaId, knowledgeGroupId, documentId, sourceRevision };
}

export function acceptsAvatarRequest(request: Request, config: AvatarConfig) {
  const host = request.headers.get('host');
  const forwardingHost = request.headers.get('x-forwarded-host');
  if (host !== config.origin.host || (forwardingHost && forwardingHost !== host)) return false;
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return false;
  return request.method === 'GET' ? !origin || origin === config.origin.origin : origin === config.origin.origin;
}

export function avatarResponse(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  });
}
