import Image from 'next/image';
import type { ReactNode, Ref } from 'react';
import type { ClipboardResourceCard } from '@/lib/homepage-avatar/contract';
import placement from './avatar-clipboard.module.css';
import styles from './hero.module.css';

export default function AvatarClipboard({ id, cards, control, viewportRef }: {
  id: string;
  cards: ClipboardResourceCard[];
  control: ReactNode;
  viewportRef: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={viewportRef} className={placement.viewport}>
      {control && <div className={placement.controls}>{control}</div>}
      <div id={id} aria-live="polite" className={placement.region}>
        {cards.length > 0 && (
          <section className={`${styles.clipboard} ${placement.panel}`} aria-label="Clipboard">
            <h3>Clipboard</h3>
            <ul className={styles.clipboardCards}>
              {cards.map((card) => (
                <li key={card.sourceId}>
                  <a href={card.href} className={styles.resourceCard}>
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
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
