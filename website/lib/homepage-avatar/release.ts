import 'server-only';

export function isHomepageAvatarEnabled() {
  return process.env.HOMEPAGE_AVATAR_ENABLED === 'true';
}
