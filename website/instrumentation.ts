export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { initializeHomepageAvatarVoicePolicy } = await import('./lib/homepage-avatar/server-voice-policy');
    initializeHomepageAvatarVoicePolicy();
  }
}
