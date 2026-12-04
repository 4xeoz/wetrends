import Image from 'next/image';
import { useCallback } from 'react';
import type { ReactNode, Ref } from 'react';
import type { ClipboardResourceCard } from '@/lib/homepage-avatar/contract';
import placement from './avatar-clipboard.module.css';
import styles from './hero.module.css';

export default function AvatarClipboard({ id, cards, control, viewportRef, open, onFocusedCardRemoved }: {
  id: string;
  cards: ClipboardResourceCard[];
  control: ReactNode;
  viewportRef: Ref<HTMLDivElement>;
  open: boolean;
  onFocusedCardRemoved: () => void;
}) {
  const keepFocus = useCallback((link: HTMLAnchorElement | null) => {
    if (!link) return;
    return () => {
      if (document.activeElement === link) onFocusedCardRemoved();
    };
  }, [onFocusedCardRemoved]);

  return (
    <div ref={viewportRef} className={placement.viewport} data-open={open}>
      {control && <div className={placement.controls}>{control}</div>}
      <div id={id} aria-live="polite" className={placement.region}>
        {cards.length > 0 && <div className={placement.content}>
          <section
            className={`${styles.clipboard} ${placement.panel}`}
            aria-label="Clipboard"
            aria-hidden={open ? undefined : true}
            inert={!open}
          >
            <h3>Clipboard</h3>
            <ul className={styles.clipboardCards}>
              {cards.map((card) => (
                <li key={card.sourceId}>
                  <a ref={keepFocus} href={card.href} className={styles.resourceCard}>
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
        </div>}
      </div>
    </div>
  );
}
