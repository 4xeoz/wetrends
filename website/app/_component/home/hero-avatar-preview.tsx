import Image from 'next/image';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import styles from './hero.module.css';

export default function HeroAvatarPreview() {
  return (
    <section className={styles.preview} aria-labelledby="homepage-ai-guide-title">
      <h2 id="homepage-ai-guide-title" className={styles.previewTitle}>
        <Sparkles aria-hidden="true" size={17} />
        WeTrends AI guide
      </h2>
      <Image
        src="/images/homepage-avatar-guide.webp"
        alt=""
        width={1040}
        height={694}
        priority
        className={styles.portrait}
        sizes="(min-width: 1472px) 640px, (min-width: 1024px) 45vw, (min-width: 640px) 608px, 90vw"
      />
      <p className={styles.previewStatus}>Voice conversations are currently unavailable.</p>
      <ul className={styles.guideLinks}>
        <li><Link href="/services/">Services</Link></li>
        <li><Link href="/case-studies/">Case studies</Link></li>
        <li><Link href="/#contact">Contact us</Link></li>
      </ul>
    </section>
  );
}
