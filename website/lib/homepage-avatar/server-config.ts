import 'server-only';

import { NextResponse } from 'next/server';

import { readActiveCorpus, resolveActiveCorpus, type ActiveCorpus } from './active-corpus';
import { UUID_PATTERN } from './contract';
import { isHomepageAvatarEnabled } from './release';
import { isSubstituteId, SUBSTITUTE_KNOWLEDGE_GROUP_ID, substituteSourceBindings } from './substitute-bindings';

export type AvatarProviderConfig = {
  apiKey: string;
  apiKeyId: string;
  organizationId: string;
  personaId: string;
  knowledgeGroupId: string;
  origin: URL;
  mode: 'live' | 'substitute';
};

const PROVIDER_NAMESPACE_PATTERN = /^[a-z0-9_-]{1,128}$/i;

export type AvatarConfig = AvatarProviderConfig & { corpus: ActiveCorpus };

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
  knowledgeGroupId: SUBSTITUTE_KNOWLEDGE_GROUP_ID,
};

function readLiveVoiceApproval() {
  const gate = process.env.HOMEPAGE_AVATAR_LIVE_GATE;
  if (gate === 'approved-single-attempt' || gate === 'approved-five-attempts') {
    console.error('[Homepage Avatar] Replace the legacy live gate with HOMEPAGE_AVATAR_LIVE_GATE=approved after reviewing the voice start limit migration in the website README.');
  }
  if (gate !== 'approved') return false;

  const enabled = process.env.HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED;
  if (enabled === undefined || enabled === 'false') return true;
  if (enabled === 'true') {
    console.error('[Homepage Avatar] HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED=true is not supported in this version.');
  } else {
    console.error('[Homepage Avatar] HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED must be true or false when set.');
  }
  return false;
}

const liveVoiceApproved = isHomepageAvatarEnabled() &&
  process.env.HOMEPAGE_AVATAR_MODE === 'live' && readLiveVoiceApproval();

export function getAvatarProviderConfig(): AvatarProviderConfig | null {
  if (!isHomepageAvatarEnabled()) return null;

  const origin = controlledOrigin(process.env.HOMEPAGE_AVATAR_ORIGIN);
  if (!origin) return null;

  const mode = process.env.HOMEPAGE_AVATAR_MODE;
  if (mode === 'substitute') return { origin, mode, ...substituteScope };

  if (mode !== 'live' || !liveVoiceApproved) return null;

  const apiKey = process.env.ANAM_API_KEY;
  const apiKeyId = process.env.HOMEPAGE_AVATAR_ANAM_KEY_ID ?? '';
  const organizationId = process.env.HOMEPAGE_AVATAR_ANAM_ORGANIZATION_ID ?? '';
  const personaId = process.env.HOMEPAGE_AVATAR_ANAM_PERSONA_ID ?? '';
  const knowledgeGroupId = process.env.HOMEPAGE_AVATAR_ANAM_KNOWLEDGE_GROUP_ID ?? '';
  if (!apiKey || ![apiKeyId, personaId].every((id) => UUID_PATTERN.test(id))) return null;
  if (![organizationId, knowledgeGroupId].every((id) => PROVIDER_NAMESPACE_PATTERN.test(id))) return null;
  if ([apiKeyId, organizationId, personaId, knowledgeGroupId].some(isSubstituteId)) return null;
  return { origin, mode, apiKey, apiKeyId, organizationId, personaId, knowledgeGroupId };
}

export function getAvatarConfig(provider: AvatarProviderConfig): AvatarConfig | null {
  const { knowledgeGroupId, mode } = provider;
  const manifestPath = process.env.HOMEPAGE_AVATAR_ACTIVE_CORPUS_FILE;
  try {
    const corpus = manifestPath !== undefined
      ? readActiveCorpus(manifestPath, knowledgeGroupId, mode === 'substitute')
      : resolveActiveCorpus(knowledgeGroupId, mode === 'substitute'
        ? substituteSourceBindings()
        : JSON.parse(process.env.HOMEPAGE_AVATAR_ANAM_SOURCE_BINDINGS ?? ''));
    if (!corpus || (mode === 'live' && [...corpus.sourcesByDocument.keys()].some(isSubstituteId))) return null;
    return { ...provider, corpus };
  } catch {
    return null;
  }
}

export function acceptsAvatarRequest(
  request: Request,
  config: AvatarProviderConfig,
  { allowDirectNavigation = false } = {},
) {
  const host = request.headers.get('host');
  const forwardingHost = request.headers.get('x-forwarded-host');
  if (host !== config.origin.host || (forwardingHost && forwardingHost !== host)) return false;
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  const directNavigation = allowDirectNavigation && request.method === 'GET' && fetchSite === 'none';
  if (fetchSite && fetchSite !== 'same-origin' && !directNavigation) return false;
  return request.method === 'GET' ? !origin || origin === config.origin.origin : origin === config.origin.origin;
}

export function avatarResponse(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  });
}
