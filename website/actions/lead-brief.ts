'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/lib/auth';
import { prisma } from '@/prisma/prisma';
import { getLeadBriefUrl, verifyLeadBriefToken } from '@/lib/events/access';
import { LeadBriefSchema, type LeadBrief } from '@/lib/events/brief';

export async function submitLeadBrief(token: string, input: LeadBrief) {
  const access = typeof token === 'string' ? verifyLeadBriefToken(token) : null;
  if (!access) return { success: false as const, message: 'This link is no longer valid.' };

  const parsed = LeadBriefSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, message: 'Please check your answers and try again.' };

  try {
    const result = await prisma.eventLead.updateMany({
      where: { id: access.eventLeadId, status: { not: 'ARCHIVED' } },
      data: { brief: parsed.data, briefSubmittedAt: new Date() },
    });
    if (result.count === 0) return { success: false as const, message: 'This link is no longer valid.' };
  } catch (error) {
    console.error('[submitLeadBrief]', error);
    return { success: false as const, message: 'We could not save your answers. Please try again.' };
  }

  revalidatePath('/me/events');
  return { success: true as const };
}

/** Admin-only: the private brief link for a lead, to paste into an email or WhatsApp. */
export async function getLeadBriefLink(eventLeadId: string) {
  const session = await auth();
  if (!session?.user?.id) return { success: false as const, message: 'Unauthorized' };
  if (!/^[a-f\d]{24}$/i.test(eventLeadId)) return { success: false as const, message: 'Invalid lead.' };
  return { success: true as const, url: getLeadBriefUrl(eventLeadId) };
}
