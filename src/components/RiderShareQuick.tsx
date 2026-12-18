import { useEffect, useState } from 'react';
import { FileText, Copy, Check, Share2, ExternalLink, Loader2 } from 'lucide-react';
import { useToast } from '@components/Toast';
import { getBandRiders, getBandRiderShareToken, bandRidersShareUrl } from '@services/riderService';

/**
 * Compacte "riders delen met festivals" — in het Band delen-venster, waar
 * bands als eerste zoeken. Het volledige beheer (link aanpassen, riders
 * bewerken) blijft in de Riders-tab; `onManage` gaat daarheen.
 * Alleen voor owner/admin tonen (de RPC weigert anderen).
 */
export default function RiderShareQuick({ bandId, bandName, onManage }: {
  bandId: string;
  bandName: string;
  onManage: () => void;
}) {
  const addToast = useToast() as unknown as (msg: string, type?: string, duration?: number) => void;
  const [state, setState] = useState<'loading' | 'empty' | 'ready' | 'error'>('loading');
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getBandRiders(bandId), getBandRiderShareToken(bandId)]).then(([riders, token]) => {
      if (cancelled) return;
      if (!token) { setState('error'); return; }
      setUrl(bandRidersShareUrl(token));
      setState(riders.length > 0 ? 'ready' : 'empty');
    });
    return () => { cancelled = true; };
  }, [bandId]);

  if (state === 'error') return null;

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      addToast('Kopiëren lukte niet — houd de link ingedrukt om hem te kopiëren.', 'info');
    }
  }

  async function share() {
    try { await navigator.share({ title: `${bandName} — riders`, text: `De riders van ${bandName}:`, url }); } catch { /* geannuleerd */ }
  }

  return (
    <div className="mb-5 p-3.5 rounded-xl bg-violet-600/10 border border-violet-500/25">
      <p className="text-xs font-semibold text-white flex items-center gap-1.5"><FileText size={13} className="text-violet-400" /> Riders voor festivals</p>

      {state === 'loading' ? (
        <div className="py-3 flex justify-center"><Loader2 size={16} className="animate-spin text-violet-400" /></div>
      ) : state === 'empty' ? (
        <>
          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
            Voeg je technische rider, stageplot of hospitality toe — dan krijg je hier één link om naar festivals te sturen.
          </p>
          <button onClick={onManage}
            className="mt-2.5 text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white px-3.5 py-2 rounded-lg transition-colors">
            Riders toevoegen
          </button>
        </>
      ) : (
        <>
          <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
            Eén vaste link: festivals zien alleen jullie riders, zonder account.
          </p>
          <div className="mt-2.5 bg-black/25 border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-300 font-mono truncate select-all">
            {url.replace(/^https?:\/\//, '')}
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            <button onClick={copy}
              className="flex items-center gap-1.5 bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors">
              {copied ? <><Check size={12} /> Gekopieerd</> : <><Copy size={12} /> Kopieer</>}
            </button>
            {canNativeShare && (
              <button onClick={share}
                className="flex items-center gap-1.5 bg-white/10 hover:bg-white/15 text-white text-xs px-3 py-1.5 rounded-lg transition-colors">
                <Share2 size={12} /> Delen
              </button>
            )}
            <a href={url} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-1.5 border border-white/10 hover:border-white/20 text-slate-300 hover:text-white text-xs px-3 py-1.5 rounded-lg transition-colors">
              <ExternalLink size={12} /> Bekijken
            </a>
            <button onClick={onManage} className="text-xs text-violet-300 hover:text-violet-200 px-2 py-1.5 transition-colors">
              Beheren →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
