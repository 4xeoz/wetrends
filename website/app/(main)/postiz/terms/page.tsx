import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'WeTrends Postiz terms of use',
  description: 'Terms for using the WeTrends Postiz workspace.',
};

export default function PostizTermsPage() {
  return (
    <>
      <h1>WeTrends Postiz terms of use</h1>
      <p>WeTrends Postiz is a self-hosted tool for authorised users to manage connected social media channels and schedule content. You are responsible for the content and settings you choose to publish.</p>
      <p>The YouTube integration uses YouTube API Services. By using those features, you agree to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>. Google describes its data handling in the <a href="https://policies.google.com/privacy">Google Privacy Policy</a>.</p>
      <p>See our <Link href="/postiz/privacy">privacy notice</Link> or contact <a href="mailto:team@wetrends.co.uk">team@wetrends.co.uk</a>.</p>
    </>
  );
}
