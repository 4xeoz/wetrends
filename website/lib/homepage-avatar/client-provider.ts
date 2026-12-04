import type { MessageStreamEvent } from '@anam-ai/js-sdk';

import {
  EVENT_ID_PATTERN, NO_RESOURCE_FACTS, PUBLIC_RESOURCES_TOOL, STALE_RESOURCE_RESULT, UUID_PATTERN,
  type AvatarSession, type ResourceToolCall,
} from './contract';

export type AvatarProviderCallbacks = {
  onSessionId(sessionId: string): void;
  onReady(sessionId: string): void;
  onClosed(): void;
  onAudioBlocked(): void;
  onUserTurn(correlationId: string, source?: 'speech-start' | 'user-message'): void;
  onCaption(event: MessageStreamEvent): void;
  onVisitorActivity?(speaking: boolean): void;
  onGuideAudio?(stream: MediaStream): void;
  findPublicResources(call: ResourceToolCall, timestampUserAction?: string): Promise<string>;
};

export type AvatarProvider = {
  start(video: HTMLVideoElement, microphone: MediaStream): Promise<void>;
  stop(): Promise<void>;
  getSessionId(): string | null;
  sendUserMessage(text: string): void;
  resumePlayback?(): Promise<void>;
};

declare global {
  interface Window {
    __wetrendsAvatarSubstitute?: (callbacks: AvatarProviderCallbacks, session: AvatarSession) => AvatarProvider;
  }
}

export async function createAvatarProvider(session: AvatarSession, callbacks: AvatarProviderCallbacks): Promise<AvatarProvider> {
  if (session.mode === 'substitute') {
    if (!window.__wetrendsAvatarSubstitute) throw new Error('Avatar substitute is unavailable');
    return window.__wetrendsAvatarSubstitute(callbacks, session);
  }

  const { createClient, AnamEvent, MessageRole, ClientError } = await import('@anam-ai/js-sdk');
  const client = createClient(session.sessionToken, {
    api: { retry: { maxAttempts: 1 } },
    metrics: { disableClientMetrics: true },
  });

  let video: HTMLVideoElement | null = null;
  let remoteVideo: MediaStream | null = null;
  let remoteAudio: MediaStream | null = null;
  let attachedMedia: MediaStream | null = null;
  let sessionId: string | null = null;
  let dataChannelOpen = false;
  let videoPlayed = false;
  let audioPlaying = false;
  let stopped = false;
  let ready = false;

  function announceReady() {
    if (stopped || ready || !sessionId || !dataChannelOpen || !videoPlayed || !audioPlaying) return;
    ready = true;
    callbacks.onReady(sessionId);
  }

  async function playRemote() {
    if (stopped || !video || !remoteVideo || !remoteAudio) return;
    const videoTracks = remoteVideo.getVideoTracks().filter((track) => track.readyState === 'live');
    const audioTracks = remoteAudio.getAudioTracks().filter((track) => track.readyState === 'live');
    if (!videoTracks.length || !audioTracks.length) return;

    attachedMedia ??= new MediaStream([...videoTracks, ...audioTracks]);
    if (video.srcObject !== attachedMedia) video.srcObject = attachedMedia;
    try {
      await video.play();
      if (stopped) return;
      audioPlaying = true;
      announceReady();
    } catch {
      if (!stopped) callbacks.onAudioBlocked();
    }
  }

  client.addListener(AnamEvent.SESSION_READY, (id) => {
    if (!UUID_PATTERN.test(id) || id !== client.getActiveSessionId()) {
      if (!stopped) callbacks.onClosed();
      return;
    }
    sessionId = id;
    callbacks.onSessionId(id);
    announceReady();
  });
  client.addListener(AnamEvent.DATA_CHANNEL_OPEN, () => {
    dataChannelOpen = true;
    announceReady();
  });
  client.addListener(AnamEvent.VIDEO_STREAM_STARTED, (stream) => {
    remoteVideo = stream;
    // The SDK attaches its video stream synchronously after this event.
    queueMicrotask(() => { void playRemote(); });
  });
  client.addListener(AnamEvent.VIDEO_PLAY_STARTED, () => {
    videoPlayed = true;
    announceReady();
  });
  client.addListener(AnamEvent.AUDIO_STREAM_STARTED, (stream) => {
    remoteAudio = stream;
    if (stopped) return;
    callbacks.onGuideAudio?.(stream);
    queueMicrotask(() => { void playRemote(); });
  });
  client.addListener(AnamEvent.CONNECTION_CLOSED, () => {
    if (!stopped) callbacks.onClosed();
  });
  client.addListener(AnamEvent.USER_SPEECH_STARTED, (id) => {
    if (stopped) return;
    callbacks.onVisitorActivity?.(true);
    callbacks.onUserTurn(id, 'speech-start');
  });
  client.addListener(AnamEvent.USER_SPEECH_ENDED, () => {
    if (!stopped) callbacks.onVisitorActivity?.(false);
  });
  client.addListener(AnamEvent.MESSAGE_STREAM_EVENT_RECEIVED, (event) => {
    if (stopped) return;
    const { role, correlationId } = event;
    if (role === MessageRole.USER && correlationId && correlationId !== 'unknown') {
      callbacks.onUserTurn(correlationId, 'user-message');
    }
    if (role === MessageRole.USER || role === MessageRole.PERSONA) callbacks.onCaption(event);
  });

  const unsubscribeTool = client.registerToolCallHandler(PUBLIC_RESOURCES_TOOL, {
    async onStart(event) {
      const args = event.arguments;
      if (stopped || !ready || event.sessionId !== sessionId) return STALE_RESOURCE_RESULT;
      if (event.toolType !== 'client' ||
        !EVENT_ID_PATTERN.test(event.toolCallId) || !EVENT_ID_PATTERN.test(event.userActionCorrelationId) ||
        typeof args?.query !== 'string' || !Array.isArray(args.candidateResourceIds)) {
        return NO_RESOURCE_FACTS;
      }
      const candidateResourceIds = args.candidateResourceIds.filter((id): id is string => typeof id === 'string');
      return callbacks.findPublicResources({
        sessionId: event.sessionId,
        toolCallId: event.toolCallId,
        correlationId: event.userActionCorrelationId,
        query: args.query,
        candidateResourceIds,
      }, event.timestampUserAction);
    },
  });

  return {
    async start(element, microphone) {
      video = element;
      try {
        await client.streamToVideoElement(element.id, microphone);
      } catch (error) {
        if (error instanceof ClientError && error.statusCode === 429) throw new AvatarCapacityError();
        throw new Error('Avatar connection unavailable');
      } finally {
        const id = client.getActiveSessionId();
        if (id && UUID_PATTERN.test(id)) callbacks.onSessionId(id);
      }
    },
    getSessionId: () => client.getActiveSessionId(),
    sendUserMessage(text) {
      if (stopped || !ready || !client.isStreaming()) throw new Error('Voice session is unavailable');
      client.sendUserMessage(text);
    },
    async stop() {
      stopped = true;
      unsubscribeTool();
      await client.stopStreaming();
    },
    resumePlayback: playRemote,
  };
}

export class AvatarCapacityError extends Error {}
