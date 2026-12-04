import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MouseEvent } from 'react';
import type { ResourceCard } from '@/lib/homepage-avatar/contract';
import styles from './hero.module.css';

export default function AvatarClipboard({ cards, canOpenCard }: {
  cards: ResourceCard[];
  canOpenCard: () => Promise<boolean>;
}) {
  const router = useRouter();
  function openCard(event: MouseEvent<HTMLAnchorElement>, pathname: string) {
    if (event.defaultPrevented || event.button > 1) return;
    event.preventDefault();
    const newTab = event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey;
    const tab = newTab ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    void canOpenCard().then((valid) => {
      if (!valid) tab?.close();
      else if (tab) tab.location.replace(pathname);
      else if (!newTab) router.push(pathname);
    });
  }

  return (
    <div aria-live="polite">
      {cards.length > 0 && (
        <section className={styles.clipboard} aria-label="Clipboard">
          <h3>Clipboard</h3>
          <ul className={styles.clipboardCards}>
            {cards.map((card) => (
              <li key={card.sourceId}>
                <Link
                  href={card.pathname}
                  prefetch={false}
                  onClick={(event) => openCard(event, card.pathname)}
                  onAuxClick={(event) => openCard(event, card.pathname)}
                  className={styles.resourceCard}
                >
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
