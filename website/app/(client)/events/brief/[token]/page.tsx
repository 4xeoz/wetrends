import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ClientEventBrief from '@/app/_component/events/client-event-brief';
import { verifyLeadBriefToken } from '@/lib/events/access';
import { emptyLeadBrief, parseStoredBrief } from '@/lib/events/brief';
import { prisma } from '@/prisma/prisma';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Plan your event | WeTrends',
  robots: { index: false, follow: false },
};

export default async function ClientEventBriefPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const access = verifyLeadBriefToken(token);
  if (!access) notFound();

  const lead = await prisma.eventLead.findUnique({
    where: { id: access.eventLeadId },
    select: { name: true, eventType: true, eventDate: true, location: true, duration: true, media: true, status: true, brief: true, briefSubmittedAt: true },
  });
  if (!lead || lead.status === 'ARCHIVED') notFound();

  const stored = parseStoredBrief(lead.brief);

  return (
    <ClientEventBrief
      token={token}
      alreadySubmitted={Boolean(lead.briefSubmittedAt && stored)}
      initialBrief={stored ?? emptyLeadBrief}
      lead={{
        firstName: lead.name.trim().split(/\s+/)[0] || lead.name,
        eventType: lead.eventType,
        eventDate: lead.eventDate.toISOString(),
        location: lead.location,
        duration: lead.duration,
        media: lead.media,
      }}
    />
  );
}
