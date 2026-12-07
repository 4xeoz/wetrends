import { z } from 'zod';

// The quick brief a client fills in after an enquiry. Every question is a tap
// on a card, with a "not sure" path, so nobody has to write an essay.

export const BRIEF_START_TIMES = [
  { id: 'afternoon', label: 'Afternoon', hint: '12pm – 5pm' },
  { id: 'early-evening', label: 'Early evening', hint: '5pm – 7pm' },
  { id: 'evening', label: 'Evening', hint: '7pm – 9pm' },
  { id: 'late', label: 'Late', hint: 'After 9pm' },
] as const;

export const BRIEF_GUEST_COUNTS = [
  { id: 'under-30', label: 'Under 30' },
  { id: '30-60', label: '30 – 60' },
  { id: '60-100', label: '60 – 100' },
  { id: '100-plus', label: '100+' },
] as const;

export const BRIEF_VENUE_TYPES = [
  { id: 'indoors', label: 'Indoors' },
  { id: 'outdoors', label: 'Outdoors' },
  { id: 'both', label: 'Both' },
] as const;

export const BRIEF_VIDEO_STYLES = [
  {
    id: 'highlight',
    label: 'Highlight film',
    description: 'A 1–2 minute cinematic recap set to music. Perfect to rewatch and share.',
    badge: 'Most popular',
  },
  {
    id: 'highlight-social',
    label: 'Highlight + social clips',
    description: 'The highlight film plus 2–3 short vertical clips ready for Instagram or TikTok.',
    badge: null,
  },
  {
    id: 'full-moments',
    label: 'Keep the key moments in full',
    description: 'Speeches and special moments kept uncut, plus a highlight film.',
    badge: null,
  },
  {
    id: 'recommend',
    label: 'Not sure, recommend for me',
    description: 'We’ll suggest the best fit for your event.',
    badge: null,
  },
] as const;

export const BRIEF_MOMENTS = [
  { id: 'arrival', label: 'Arrival & entrance' },
  { id: 'cake', label: 'Cake & candles' },
  { id: 'speeches', label: 'Speeches & toasts' },
  { id: 'family', label: 'Family & group photos' },
  { id: 'dancing', label: 'Dancing & party vibe' },
  { id: 'decor', label: 'Decor & venue details' },
  { id: 'candid', label: 'Candid guest moments' },
  { id: 'surprise', label: 'A surprise moment' },
] as const;

export const BRIEF_EXTRAS = [
  { id: 'prints', label: 'Printed photos' },
  { id: 'teaser', label: 'Next-day teaser clip' },
  { id: 'none', label: 'No extras for now' },
] as const;

type Ids<T extends readonly { id: string }[]> = T[number]['id'];
const ids = <T extends readonly { id: string }[]>(list: T) => list.map((item) => item.id) as [Ids<T>, ...Ids<T>[]];

export const LeadBriefSchema = z.object({
  celebrant: z.string().trim().max(80).optional().default(''),
  occasion: z.string().trim().max(80).optional().default(''),
  venue: z.string().trim().max(160).optional().default(''),
  venueType: z.enum(ids(BRIEF_VENUE_TYPES)).nullable().default(null),
  startTime: z.enum(ids(BRIEF_START_TIMES)).nullable().default(null),
  guests: z.enum(ids(BRIEF_GUEST_COUNTS)).nullable().default(null),
  videoStyle: z.enum(ids(BRIEF_VIDEO_STYLES)).nullable().default(null),
  moments: z.array(z.enum(ids(BRIEF_MOMENTS))).max(BRIEF_MOMENTS.length).default([]),
  extras: z.array(z.enum(ids(BRIEF_EXTRAS))).max(BRIEF_EXTRAS.length).default([]),
  notes: z.string().trim().max(1000).optional().default(''),
  wantsCall: z.boolean().default(false),
});

export type LeadBrief = z.infer<typeof LeadBriefSchema>;

export const emptyLeadBrief: LeadBrief = {
  celebrant: '',
  occasion: '',
  venue: '',
  venueType: null,
  startTime: null,
  guests: null,
  videoStyle: null,
  moments: [],
  extras: [],
  notes: '',
  wantsCall: false,
};

/** Read a stored brief safely; anything unexpected becomes the empty brief. */
export function parseStoredBrief(value: unknown): LeadBrief | null {
  if (!value || typeof value !== 'object') return null;
  const parsed = LeadBriefSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function labelFor<T extends readonly { id: string; label: string }[]>(list: T, id: string | null) {
  return list.find((item) => item.id === id)?.label ?? null;
}

/** Human-readable rows for the admin view. */
export function summariseBrief(brief: LeadBrief) {
  const startTime = BRIEF_START_TIMES.find((item) => item.id === brief.startTime);
  return [
    { label: 'Celebrating', value: [brief.celebrant, brief.occasion].filter(Boolean).join(' · ') || null },
    { label: 'Venue', value: [brief.venue, labelFor(BRIEF_VENUE_TYPES, brief.venueType)].filter(Boolean).join(' · ') || null },
    { label: 'Starts', value: startTime ? `${startTime.label} (${startTime.hint})` : null },
    { label: 'Guests', value: labelFor(BRIEF_GUEST_COUNTS, brief.guests) },
    { label: 'Video', value: labelFor(BRIEF_VIDEO_STYLES, brief.videoStyle) },
    { label: 'Moments', value: brief.moments.map((id) => labelFor(BRIEF_MOMENTS, id)).filter(Boolean).join(', ') || null },
    { label: 'Extras', value: brief.extras.map((id) => labelFor(BRIEF_EXTRAS, id)).filter(Boolean).join(', ') || null },
    { label: 'Notes', value: brief.notes || null },
    { label: 'Call', value: brief.wantsCall ? 'Would like a quick call' : null },
  ].filter((row): row is { label: string; value: string } => Boolean(row.value));
}
