import 'server-only';

import { isHomepageAvatarEnabled } from './release';

type LiveVoicePolicy = { voiceStartLimit: number | null };

const server = globalThis as typeof globalThis & { homepageAvatarLiveVoicePolicy?: LiveVoicePolicy | null };

function readLiveVoicePolicy(): LiveVoicePolicy | null {
  const gate = process.env.HOMEPAGE_AVATAR_LIVE_GATE;
  if (gate === 'approved-single-attempt' || gate === 'approved-five-attempts') {
    console.error('[Homepage Avatar] Replace the legacy live gate with HOMEPAGE_AVATAR_LIVE_GATE=approved after reviewing the voice start limit migration in the website README.');
  }
  if (gate !== 'approved') return null;

  const enabled = process.env.HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED;
  if (enabled === undefined || enabled === 'false') return { voiceStartLimit: null };
  if (enabled !== 'true') {
    console.error('[Homepage Avatar] HOMEPAGE_AVATAR_VOICE_START_LIMIT_ENABLED must be true or false when set.');
    return null;
  }

  const count = process.env.HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT ?? '';
  const voiceStartLimit = Number(count);
  if (!/^\d+$/.test(count) || !Number.isSafeInteger(voiceStartLimit) || voiceStartLimit < 2) {
    console.error('[Homepage Avatar] HOMEPAGE_AVATAR_VOICE_START_LIMIT_COUNT must be a safe decimal integer of at least 2 when the limit is enabled.');
    return null;
  }
  return { voiceStartLimit };
}

export function initializeHomepageAvatarVoicePolicy(): LiveVoicePolicy | null {
  if (server.homepageAvatarLiveVoicePolicy === undefined) {
    server.homepageAvatarLiveVoicePolicy = isHomepageAvatarEnabled() && process.env.HOMEPAGE_AVATAR_MODE === 'live'
      ? readLiveVoicePolicy()
      : null;
  }
  return server.homepageAvatarLiveVoicePolicy;
}
