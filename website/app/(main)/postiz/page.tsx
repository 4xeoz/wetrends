import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'WeTrends Postiz',
  description: 'The WeTrends workspace for managing and scheduling social media content.',
};

export default function PostizHomePage() {
  return (
    <>
      <h1>WeTrends Postiz</h1>
      <p>WeTrends operates a self-hosted Postiz workspace for managing and scheduling social media content. Authorised workspace users can connect channels, prepare videos and captions, choose publication settings, and schedule posts. The YouTube integration can also retrieve available channel and video analytics.</p>
      <p>When you connect YouTube, Google asks you to choose an account or channel and approve access. The permissions requested can allow the service to manage YouTube content and view analytics.</p>
      <p><a href="https://postiz.wetrends.co.uk/">Open the Postiz workspace</a> · <Link href="/postiz/privacy">Read the privacy notice</Link></p>
    </>
  );
}
