'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  Loader2,
  LockKeyhole,
  MapPin,
  Phone,
  Sparkles,
} from 'lucide-react';
import { submitLeadBrief } from '@/actions/lead-brief';
import {
  BRIEF_EXTRAS,
  BRIEF_GUEST_COUNTS,
  BRIEF_MOMENTS,
  BRIEF_START_TIMES,
  BRIEF_VENUE_TYPES,
  BRIEF_VIDEO_STYLES,
  type LeadBrief,
} from '@/lib/events/brief';

type BriefLead = {
  firstName: string;
  eventType: string;
  eventDate: string;
  location: string;
  duration: string;
  media: string;
};

const ACCENT = '#C72C5B';

export default function ClientEventBrief({
  token,
  lead,
  initialBrief,
  alreadySubmitted,
}: {
  token: string;
  lead: BriefLead;
  initialBrief: LeadBrief;
  alreadySubmitted: boolean;
}) {
  const [brief, setBrief] = useState<LeadBrief>(initialBrief);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const isCorporate = /corporate|business|company|work/i.test(lead.eventType);
  const wantsVideo = /video/i.test(lead.media);
  const dateLabel = new Date(lead.eventDate).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

  const answered = useMemo(() => {
    const checks = [
      Boolean(brief.celebrant || brief.occasion),
      Boolean(brief.venue || brief.venueType),
      Boolean(brief.startTime),
      Boolean(brief.guests),
      brief.moments.length > 0,
      ...(wantsVideo ? [Boolean(brief.videoStyle)] : []),
    ];
    return { done: checks.filter(Boolean).length, total: checks.length };
  }, [brief, wantsVideo]);

  function set<K extends keyof LeadBrief>(key: K, value: LeadBrief[K]) {
    setBrief((current) => ({ ...current, [key]: value }));
    setError('');
  }

  function toggle(key: 'moments' | 'extras', id: string) {
    setBrief((current) => {
      const list = current[key] as string[];
      let next = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
      if (key === 'extras') {
        // "No extras" and real extras are mutually exclusive.
        next = id === 'none' ? (next.includes('none') ? ['none'] : []) : next.filter((item) => item !== 'none');
      }
      return { ...current, [key]: next };
    });
    setError('');
  }

  async function submit() {
    if (saving) return;
    setSaving(true);
    setError('');
    const result = await submitLeadBrief(token, brief).catch(() => ({ success: false as const, message: 'We could not save your answers. Please try again.' }));
    setSaving(false);
    if (!result.success) {
      setError(result.message);
      return;
    }
    setDone(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (done) {
    return (
      <main className="min-h-screen bg-[#F8F5F3] text-[#0F0F0F]">
        <PrivateHeader />
        <section className="relative isolate flex min-h-[calc(100vh-74px)] items-center overflow-hidden">
          <Image src="/images/events-mesh-light.png?v=brand-magenta" alt="" fill priority sizes="100vw" className="pointer-events-none absolute inset-0 object-cover" />
          <div className="absolute inset-0 bg-white/30" />
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="relative mx-auto max-w-2xl px-5 py-20 text-center"
          >
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white text-[#C72C5B] shadow-xl shadow-[#C72C5B]/15"><CheckCircle2 className="h-7 w-7" /></span>
            <h1 className="mt-8 text-[clamp(2.8rem,7vw,5rem)] font-bold leading-[0.9] tracking-[-0.06em]">
              Thank you, {lead.firstName}.
              <span className="mt-2 block font-serif text-[0.7em] font-normal italic text-[#C72C5B]">We’ve got it from here.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-md text-lg leading-relaxed text-black/55">
              We’ll put together your private offer for {dateLabel} and send it to you shortly{brief.wantsCall ? ', and give you a quick call first' : ''}.
            </p>
            <button type="button" onClick={() => setDone(false)} className="mt-8 text-sm font-bold text-black/50 underline decoration-black/20 underline-offset-4 transition hover:text-black">
              Change my answers
            </button>
          </motion.div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F8F5F3] pb-48 text-[#0F0F0F]">
      <PrivateHeader />

      <section className="relative isolate overflow-hidden border-b border-black/[0.06]">
        <Image src="/images/events-mesh-light.png?v=brand-magenta" alt="" fill priority sizes="100vw" className="pointer-events-none absolute inset-0 object-cover" />
        <div className="absolute inset-0 bg-white/25" />
        <div className="relative mx-auto max-w-4xl px-4 pb-14 pt-12 sm:px-6 lg:py-20">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#C72C5B]/15 bg-white/60 px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] text-[#C72C5B] backdrop-blur">
            <Sparkles className="h-3.5 w-3.5" /> Your quick brief · 2 minutes
          </span>
          <h1 className="mt-7 text-[clamp(3.2rem,8vw,6.5rem)] font-bold leading-[0.86] tracking-[-0.065em]">
            Hi, {lead.firstName}.
            <span className="mt-2 block font-serif text-[0.7em] font-normal italic text-[#C72C5B]">Let’s plan your day.</span>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-relaxed text-black/55">
            Just tap what fits. Not sure about something? Skip it, and we’ll recommend what works best.
          </p>

          <div className="mt-9 rounded-[1.6rem] border border-black/[0.06] bg-white/70 p-5 backdrop-blur-xl sm:p-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-black/40">What you’ve told us</p>
            <div className="mt-4 grid gap-3 text-sm font-semibold sm:grid-cols-2">
              <Fact icon={<CalendarDays className="h-4 w-4" />} text={dateLabel} />
              <Fact icon={<MapPin className="h-4 w-4" />} text={lead.location} />
              <Fact icon={<Clock3 className="h-4 w-4" />} text={lead.duration} />
              <Fact icon={<Camera className="h-4 w-4" />} text={lead.media} />
            </div>
          </div>

          {alreadySubmitted && (
            <p className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-900">
              We already have your answers. Change anything below and press save again.
            </p>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-4xl space-y-14 px-4 py-14 sm:px-6 md:space-y-20 md:py-20">
        <Step number="01" title={isCorporate ? 'Tell us about the occasion.' : 'Who are we celebrating?'}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label={isCorporate ? 'Company or team' : 'Their name'}
              placeholder={isCorporate ? 'e.g. Acme Ltd' : 'e.g. Sara'}
              value={brief.celebrant}
              onChange={(value) => set('celebrant', value)}
            />
            <TextField
              label={isCorporate ? 'The occasion' : 'Which birthday or occasion?'}
              placeholder={isCorporate ? 'e.g. Christmas party' : 'e.g. 30th, or a surprise party'}
              value={brief.occasion}
              onChange={(value) => set('occasion', value)}
            />
          </div>
        </Step>

        <Step number="02" title="Where is it?">
          <TextField
            label="Venue name or postcode"
            placeholder="Venue name, or just the postcode"
            value={brief.venue}
            onChange={(value) => set('venue', value)}
          />
          <ChipRow className="mt-4">
            {BRIEF_VENUE_TYPES.map((option) => (
              <Chip key={option.id} selected={brief.venueType === option.id} onClick={() => set('venueType', brief.venueType === option.id ? null : option.id)}>
                {option.label}
              </Chip>
            ))}
          </ChipRow>
        </Step>

        <Step number="03" title="When does it start, and how busy?">
          <p className="mb-3 text-sm font-semibold text-black/50">Start time</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {BRIEF_START_TIMES.map((option) => (
              <OptionCard key={option.id} selected={brief.startTime === option.id} onClick={() => set('startTime', brief.startTime === option.id ? null : option.id)}>
                <span className="block text-base font-bold">{option.label}</span>
                <span className="mt-1 block text-xs font-semibold text-black/45">{option.hint}</span>
              </OptionCard>
            ))}
          </div>
          <p className="mb-3 mt-7 text-sm font-semibold text-black/50">Roughly how many guests?</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {BRIEF_GUEST_COUNTS.map((option) => (
              <OptionCard key={option.id} selected={brief.guests === option.id} onClick={() => set('guests', brief.guests === option.id ? null : option.id)}>
                <span className="block text-base font-bold">{option.label}</span>
              </OptionCard>
            ))}
          </div>
        </Step>

        {wantsVideo && (
          <Step number="04" title="Which video feels right?">
            <div className="grid gap-3 md:grid-cols-2">
              {BRIEF_VIDEO_STYLES.map((option) => (
                <OptionCard key={option.id} selected={brief.videoStyle === option.id} onClick={() => set('videoStyle', brief.videoStyle === option.id ? null : option.id)} tall>
                  {option.badge && <span className="mb-3 inline-block rounded-full bg-[#FFF0F4] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#C72C5B]">{option.badge}</span>}
                  <span className="block text-lg font-bold">{option.label}</span>
                  <span className="mt-1.5 block text-sm leading-relaxed text-black/50">{option.description}</span>
                </OptionCard>
              ))}
            </div>
          </Step>
        )}

        <Step number={wantsVideo ? '05' : '04'} title="Which moments matter most?" hint="Pick as many as you like.">
          <ChipRow>
            {BRIEF_MOMENTS.map((option) => (
              <Chip key={option.id} selected={brief.moments.includes(option.id)} onClick={() => toggle('moments', option.id)}>
                {option.label}
              </Chip>
            ))}
          </ChipRow>
        </Step>

        <Step number={wantsVideo ? '06' : '05'} title="Anything else?" hint="All optional.">
          <p className="mb-3 text-sm font-semibold text-black/50">Interested in extras?</p>
          <ChipRow>
            {BRIEF_EXTRAS.map((option) => (
              <Chip key={option.id} selected={brief.extras.includes(option.id)} onClick={() => toggle('extras', option.id)}>
                {option.label}
              </Chip>
            ))}
          </ChipRow>
          <label className="mt-7 block">
            <span className="mb-3 block text-sm font-semibold text-black/50">A theme, surprise, tradition, or anything we should plan for?</span>
            <textarea
              value={brief.notes}
              onChange={(event) => set('notes', event.target.value.slice(0, 1000))}
              rows={3}
              placeholder="Optional"
              className="w-full resize-none rounded-2xl border-2 border-black/10 bg-white px-5 py-4 text-base outline-none transition placeholder:text-black/30 focus:border-[#C72C5B]"
            />
          </label>
          <button
            type="button"
            aria-pressed={brief.wantsCall}
            onClick={() => set('wantsCall', !brief.wantsCall)}
            className={`mt-4 flex w-full items-center gap-4 rounded-2xl border-2 px-5 py-4 text-left transition ${brief.wantsCall ? 'border-[#C72C5B] bg-white' : 'border-black/10 bg-white/60 hover:border-[#C72C5B]/35'}`}
          >
            <span className={`grid h-10 w-10 flex-none place-items-center rounded-full ${brief.wantsCall ? 'bg-[#C72C5B] text-white' : 'bg-[#F5ECEF] text-[#C72C5B]'}`}><Phone className="h-4 w-4" /></span>
            <span>
              <span className="block font-bold">I’d rather talk it through</span>
              <span className="block text-sm text-black/45">We’ll give you a quick 5-minute call.</span>
            </span>
            {brief.wantsCall && <Check className="ml-auto h-5 w-5 text-[#C72C5B]" />}
          </button>
        </Step>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-black/[0.06] bg-white/90 backdrop-blur-xl">
        {/* Bottom padding keeps the button clear of the site-wide "Privacy choices" pill on smaller screens. */}
        <div className="mx-auto flex max-w-4xl items-center gap-4 px-4 pb-12 pt-4 sm:px-6 lg:pb-4">
          <div className="hidden min-w-0 flex-1 sm:block">
            <p className="text-sm font-bold">{answered.done} of {answered.total} answered</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.06]">
              <motion.div className="h-full rounded-full" style={{ backgroundColor: ACCENT }} animate={{ width: `${(answered.done / answered.total) * 100}%` }} transition={{ duration: 0.3 }} />
            </div>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto">
            <AnimatePresence>
              {error && (
                <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="alert" className="text-xs font-semibold text-red-600">
                  {error}
                </motion.p>
              )}
            </AnimatePresence>
            <button
              type="button"
              onClick={submit}
              disabled={saving}
              className="group flex w-full items-center justify-center gap-2 rounded-full bg-[#C72C5B] px-7 py-4 text-sm font-bold text-white transition hover:bg-[#0F0F0F] disabled:cursor-wait disabled:opacity-60 sm:w-auto"
            >
              {saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Sending…</> : <>{answered.done === 0 ? 'Just recommend everything' : 'Send my answers'} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></>}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}

function PrivateHeader() {
  return (
    <header className="flex h-[74px] items-center justify-between border-b border-black/[0.06] bg-white px-4 sm:px-8">
      <Link href="/events" className="text-sm font-black tracking-[-0.02em]">WETRENDS</Link>
      <span className="inline-flex items-center gap-2 text-xs font-semibold text-black/40"><LockKeyhole className="h-3.5 w-3.5" /> Private link</span>
    </header>
  );
}

function Fact({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <span className="flex items-center gap-3">
      <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-[#FFF0F4] text-[#C72C5B]">{icon}</span>
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
}

function Step({ number, title, hint, children }: { number: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C72C5B]">{number}</p>
      <h2 className="mt-3 text-3xl font-bold tracking-[-0.045em] sm:text-4xl">{title}</h2>
      {hint && <p className="mt-2 text-sm text-black/45">{hint}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

function TextField({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-black/50">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, 160))}
        placeholder={placeholder}
        className="w-full rounded-2xl border-2 border-black/10 bg-white px-5 py-4 text-base outline-none transition placeholder:text-black/30 focus:border-[#C72C5B]"
      />
    </label>
  );
}

function OptionCard({ selected, onClick, tall, children }: { selected: boolean; onClick: () => void; tall?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`relative rounded-2xl border-2 p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#C72C5B]/25 sm:p-5 ${tall ? 'min-h-36' : ''} ${selected ? 'border-[#C72C5B] bg-white shadow-lg shadow-[#C72C5B]/10' : 'border-black/10 bg-white/60 hover:border-[#C72C5B]/35 hover:bg-white'}`}
    >
      {children}
      {selected && (
        <span className="absolute right-3 top-3 grid h-6 w-6 place-items-center rounded-full bg-[#C72C5B] text-white"><Check className="h-3.5 w-3.5" /></span>
      )}
    </button>
  );
}

function ChipRow({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return <div className={`flex flex-wrap gap-2.5 ${className}`}>{children}</div>;
}

function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-full border-2 px-5 py-3 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#C72C5B]/25 ${selected ? 'border-[#C72C5B] bg-[#C72C5B] text-white' : 'border-black/10 bg-white text-black/70 hover:border-[#C72C5B]/40'}`}
    >
      {selected && <Check className="h-3.5 w-3.5" />}
      {children}
    </button>
  );
}
