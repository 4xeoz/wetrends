'use client';

import { useState } from 'react';
import { Check, Link2, Loader2 } from 'lucide-react';
import { getLeadBriefLink } from '@/actions/lead-brief';

export default function AdminLeadBriefLink({ leadId }: { leadId: string }) {
  const [state, setState] = useState<'idle' | 'loading' | 'copied' | 'error'>('idle');
  const [url, setUrl] = useState('');

  async function copy() {
    setState('loading');
    const result = await getLeadBriefLink(leadId).catch(() => ({ success: false as const, message: 'Failed' }));
    if (!result.success) {
      setState('error');
      return;
    }
    setUrl(result.url);
    try {
      await navigator.clipboard.writeText(result.url);
      setState('copied');
      window.setTimeout(() => setState('idle'), 2500);
    } catch {
      // Clipboard can be blocked; the link is shown below so it can be copied by hand.
      setState('error');
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={copy}
        disabled={state === 'loading'}
        className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-4 py-2.5 text-xs font-bold transition hover:border-[#C72C5B] disabled:opacity-60"
      >
        {state === 'loading' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : state === 'copied' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}
        {state === 'copied' ? 'Link copied' : 'Copy brief link'}
      </button>
      {state === 'error' && url && <input readOnly value={url} onFocus={(event) => event.target.select()} className="w-64 rounded-lg border border-black/10 px-2 py-1 text-[11px]" />}
      {state === 'error' && !url && <span className="text-[11px] font-semibold text-red-600">Could not create the link.</span>}
    </div>
  );
}
