import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'WeTrends Postiz privacy notice',
  description: 'How the WeTrends Postiz workspace uses YouTube and Google account information.',
};

export default function PostizPrivacyPage() {
  return (
    <>
      <h1>WeTrends Postiz privacy notice</h1>
      <p>WeTrends operates this self-hosted Postiz service. Contact <a href="mailto:team@wetrends.co.uk">team@wetrends.co.uk</a> with privacy questions or requests.</p>

      <h2>YouTube and Google data</h2>
      <p>This service uses YouTube API Services. When you connect a Google account or YouTube channel, it can access account profile and channel identifiers, channel details, video information and available analytics. It stores access and refresh tokens to maintain the connection. Google asks you to review the requested permissions before access is granted; those permissions can include managing videos and other channel content, including editing or deleting it.</p>
      <p>The service uses this information to connect the channel, display its details, schedule and upload content you request, and retrieve available analytics. Videos, captions, titles, descriptions and publication settings you provide are sent to YouTube when you ask the service to publish them.</p>

      <h2>Sharing and service providers</h2>
      <p>The service runs on WeTrends-managed infrastructure. Information can be accessed by authorised users of the Postiz workspace and by infrastructure providers involved in operating the service. Google and YouTube handle information in accordance with the <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.</p>

      <h2>Retention and control</h2>
      <p>Connected account information and tokens are retained to operate the connection. To request deletion of information held by WeTrends, email <a href="mailto:team@wetrends.co.uk">team@wetrends.co.uk</a>. You can also revoke the app&apos;s Google access through <a href="https://myaccount.google.com/permissions">Google Account permissions</a>. Deleting information from the service does not delete videos or other content from YouTube.</p>
      <p>For information about this website, including cookies, see the <a href="/privacy">WeTrends privacy and cookies notice</a>.</p>
    </>
  );
}
