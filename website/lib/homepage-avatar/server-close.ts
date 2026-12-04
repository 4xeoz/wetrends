import 'server-only';

import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import type { AvatarAttempt } from './server-attempts';
import type { AvatarProviderConfig } from './server-config';
import { avatarSessionIdentity, matchesAvatarAttempt, requestAnam, verifyAvatarSession } from './server-provider';

type CloseResult =
  | { status: 'session-not-observed' | 'identity-unconfirmed' | 'provider-unavailable' }
  | { status: 'stop-required' | 'terminal-unconfirmed'; sessionId: string }
  | { status: 'terminal'; sessionId: string; endTime: string; exitStatus: string };

type CloseCheck = {
  hint?: string;
  checkedHint?: string;
  pending?: Promise<CloseResult>;
  terminal?: Extract<CloseResult, { status: 'terminal' }>;
};

const checks = new WeakMap<AvatarAttempt, CloseCheck>();
const sessionList = z.object({
  data: z.array(avatarSessionIdentity).max(100),
  meta: z.object({ total: z.number().int().nonnegative(), next: z.number().int().nullable() }),
});

async function findAttemptSession(config: AvatarProviderConfig, attempt: AvatarAttempt, signal: AbortSignal) {
  const query = new URLSearchParams({
    search: attempt.label,
    apiKeyId: attempt.apiKeyId,
    personaId: attempt.personaId,
    from: new Date(attempt.createdAt).toISOString(),
    perPage: '100',
  });
  const response = await requestAnam(config, attempt, `/v1/sessions?${query}`, signal);
  if (!response.ok) return { status: 'provider-unavailable' } as const;
  const sessions = sessionList.safeParse(await response.json());
  if (!sessions.success || sessions.data.meta.next !== null || sessions.data.meta.total !== sessions.data.data.length) {
    return { status: 'identity-unconfirmed' } as const;
  }

  const entries = sessions.data.data;
  const labelled = entries.filter((session) => session.clientLabel === attempt.label);
  if (labelled.length === 1 && matchesAvatarAttempt(labelled[0], attempt)) {
    return { sessionId: labelled[0].id };
  }
  return { status: entries.length ? 'identity-unconfirmed' : 'session-not-observed' } as const;
}

async function checkClose(config: AvatarProviderConfig, attempt: AvatarAttempt, check: CloseCheck): Promise<CloseResult> {
  const signal = AbortSignal.timeout(10_000);
  const verify = (id: string) => verifyAvatarSession(config, attempt, id, signal).catch(() => null);
  let mayStop = config.mode === 'substitute' || process.env.HOMEPAGE_AVATAR_ANAM_ALLOW_STOP === 'true';
  let result: CloseResult = { status: 'provider-unavailable' };
  let stopRequested = false;

  try {
    for (const delay of [0, 250, 750, 1_500, 2_500, 3_000]) {
      if (delay) await wait(delay, undefined, { signal });
      if (Date.now() >= attempt.expiresAt) break;

      const verifiedId = attempt.verifiedSessionId;
      const hint = check.hint;
      const requestedId = verifiedId ?? hint;
      check.checkedHint = hint;
      let session = requestedId ? await verify(requestedId) : null;
      if (!session && !verifiedId) {
        const match = await findAttemptSession(config, attempt, signal);
        if (match.status) {
          result = hint && match.status === 'session-not-observed' ? { status: 'identity-unconfirmed' } : match;
          continue;
        }
        session = await verify(match.sessionId);
      }
      if (!session) {
        if (!verifiedId) result = { status: 'identity-unconfirmed' };
        continue;
      }

      attempt.verifiedSessionId = session.id;
      if (session.endTime && Number.isFinite(Date.parse(session.endTime)) && session.exitStatus) {
        return { status: 'terminal', sessionId: session.id, endTime: session.endTime, exitStatus: session.exitStatus };
      }

      const awaitingReadback = mayStop || session.endTime || session.exitStatus;
      result = { status: awaitingReadback ? 'terminal-unconfirmed' : 'stop-required', sessionId: session.id };
      if (!mayStop || stopRequested || session.endTime || session.exitStatus ||
        signal.aborted || Date.now() >= attempt.expiresAt) continue;

      // A stop acknowledgement is not a terminal readback.
      stopRequested = true;
      const stop = await requestAnam(config, attempt, `/v1/sessions/${session.id}/stop`, signal, undefined, 'POST')
        .catch(() => null);
      if (stop?.status === 401 || stop?.status === 403) {
        mayStop = false;
        result = { status: 'stop-required', sessionId: session.id };
      }
    }
  } catch {
    // Provider exception payloads may contain sensitive details.
  }
  return result;
}

export function reconcileAvatarClose(
  config: AvatarProviderConfig,
  attempt: AvatarAttempt,
  hint?: string,
): Promise<CloseResult> {
  let check = checks.get(attempt);
  if (!check) {
    check = {};
    checks.set(attempt, check);
  }
  if (check.terminal) return Promise.resolve(check.terminal);
  if (hint) check.hint = hint;
  const currentCheck = check;
  if (currentCheck.pending) {
    return currentCheck.pending.then((result) => {
      if (!hint || result.status === 'terminal' || currentCheck.checkedHint === hint) return result;
      return reconcileAvatarClose(config, attempt, hint);
    });
  }

  currentCheck.checkedHint = undefined;
  currentCheck.pending = checkClose(config, attempt, currentCheck).then((result) => {
    if (result.status === 'terminal') currentCheck.terminal = result;
    currentCheck.hint = undefined;
    currentCheck.pending = undefined;
    return result;
  });
  return currentCheck.pending;
}
