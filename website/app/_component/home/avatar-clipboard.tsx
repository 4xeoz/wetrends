import Image from 'next/image';
import Link from 'next/link';
import type { ResourceCard } from '@/lib/homepage-avatar/contract';
import styles from './hero.module.css';

export default function AvatarClipboard({ cards }: { cards: ResourceCard[] }) {
  return (
    <div aria-live="polite">
      {cards.length > 0 && (
        <section className={styles.clipboard} aria-label="Clipboard">
          <h3>Clipboard</h3>
          <ul className={styles.clipboardCards}>
            {cards.map((card) => (
              <li key={card.sourceId}>
                <Link href={card.pathname} className={styles.resourceCard}>
                  {card.image && (
                    <Image
                      src={card.image}
                      alt=""
                      width={116}
                      height={82}
                      sizes="86px"
                      className={styles.resourceImage}
                    />
                  )}
                  <div>
                    <span className={styles.resourceTitle}>{card.title}</span>
                    <p>{card.summary}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
