import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2, FileText, Download, AlertCircle, Printer } from 'lucide-react';
import { getPublicRider, getPublicBandRiders, type PublicRider } from '@services/riderService';
import { avatarPlaceholder } from '@utils/placeholder';
import { optimizedImage } from '@lib/image';

// pdf.js alleen laden als er echt een PDF op de pagina staat.
const PdfPages = lazy(() => import('@components/PdfPages'));
const isPdf = (f: { file_type: string | null; file_name: string }) =>
  f.file_type === 'application/pdf' || /\.pdf$/i.test(f.file_name);

const RIDER_TYPE_LABELS: Record<string, string> = {
  technical: 'Technical Rider',
  hospitality: 'Hospitality Rider',
  stage_plot: 'Stage Plot',
  input_list: 'Input List',
  lighting: 'Lighting Rider',
  other: 'Document',
};

type Rider = Omit<PublicRider, 'band_name' | 'band_image_url'>;
interface Shared { band_name: string; band_image_url: string | null; riders: Rider[] }

function formatSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function RiderSection({ rider, showType }: { rider: Rider; showType: boolean }) {
  return (
    <section id={`rider-${rider.id}`} className="scroll-mt-6 break-inside-avoid-page">
      {showType && (
        <p className="text-[11px] font-semibold text-violet-400 print:text-violet-700 uppercase tracking-wider mb-1">
          {RIDER_TYPE_LABELS[rider.type] ?? 'Document'}
        </p>
      )}
      <h2 className="text-xl sm:text-2xl font-bold text-white print:text-black mb-3">{rider.title}</h2>
      {rider.description && (
        <p className="text-slate-300 print:text-slate-800 leading-relaxed whitespace-pre-line mb-6">{rider.description}</p>
      )}

      {rider.files.length > 0 ? (
        <div className="space-y-3">
          {rider.files.map(f => {
            const isImage = (f.file_type ?? '').startsWith('image/');
            if (isPdf(f)) {
              return (
                <Suspense key={f.id} fallback={
                  <div className="aspect-[1/1.414] w-full rounded-xl border border-white/10 bg-white/5 flex items-center justify-center">
                    <Loader2 size={22} className="animate-spin text-violet-400" />
                  </div>
                }>
                  <PdfPages url={f.file_url} fileName={f.file_name} />
                </Suspense>
              );
            }
            if (isImage) {
              return (
                <a key={f.id} href={f.file_url} target="_blank" rel="noopener noreferrer" className="block">
                  <img decoding="async" loading="lazy" src={optimizedImage(f.file_url, 1400)} alt={f.file_name}
                    className="w-full rounded-xl border border-white/10 print:border-slate-300 bg-white/5" />
                  <p className="text-xs text-slate-500 mt-1.5">{f.file_name}</p>
                </a>
              );
            }
            return (
              <div key={f.id}>
                <a href={f.file_url} target="_blank" rel="noopener noreferrer" download={f.file_name}
                  className="no-print flex items-center gap-3 bg-white/5 border border-white/10 hover:border-violet-500/40 rounded-xl px-4 py-3 transition-colors">
                  <FileText size={18} className="text-violet-400 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-white truncate">{f.file_name}</p>
                    {f.size_bytes ? <p className="text-xs text-slate-500">{formatSize(f.size_bytes)}</p> : null}
                  </div>
                  <Download size={16} className="text-slate-400 shrink-0" />
                </a>
                <p className="hidden print:block text-sm text-slate-700">{f.file_name} — zie bijgevoegd bestand</p>
              </div>
            );
          })}
        </div>
      ) : !rider.description ? (
        <p className="text-sm text-slate-500">Geen bestanden bijgevoegd.</p>
      ) : null}
    </section>
  );
}

/**
 * Publieke rider-pagina, zonder account en zonder de rest van de app (zie
 * isRiderShare in App.tsx):
 *   /rider/:token   — één rider (link per document)
 *   /riders/:token  — alle gedeelde riders van een band (één link voor
 *                     festivals/organisatoren)
 * De enige weg naar de data zijn de security-definer RPC's
 * get_public_rider / get_public_band_riders, beperkt tot wat die token deelt.
 */
export default function PublicRiderPage({ scope = 'rider' }: { scope?: 'rider' | 'band' }) {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Shared | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const load = scope === 'band'
      ? getPublicBandRiders(token)
      : getPublicRider(token).then(r => r && ({ band_name: r.band_name, band_image_url: r.band_image_url, riders: [r] }));
    load.then(d => {
      if (!active) return;
      setData(d);
      setLoading(false);
    });
    return () => { active = false; };
  }, [token, scope]);

  // Titel voor het tabblad/de link, en buiten zoekmachines houden.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);
  useEffect(() => {
    if (data) document.title = `${data.band_name} — ${scope === 'band' || data.riders.length > 1 ? 'Riders' : data.riders[0]?.title ?? 'Rider'}`;
  }, [data, scope]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0f0c1a]">
        <Loader2 size={28} className="animate-spin text-violet-400" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#0f0c1a] px-6 text-center">
        <AlertCircle size={28} className="text-red-400" />
        <div>
          <p className="text-lg font-semibold text-white">Rider niet gevonden</p>
          <p className="text-sm text-slate-500 mt-1 max-w-xs">
            Deze link is ongeldig of niet langer beschikbaar. Vraag de band om een nieuwe link.
          </p>
        </div>
      </div>
    );
  }

  const multiple = data.riders.length > 1;

  return (
    <div className="min-h-screen bg-[#0f0c1a] print:bg-white">
      <style>{`
        @media print {
          body { background: white !important; }
          .no-print { display: none !important; }
        }
      `}</style>
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-10 print:py-0 print:px-0">
        <header className="flex items-center gap-3 mb-8 print:mb-6">
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/10 border border-white/15 print:border-slate-300 shrink-0">
            <img decoding="async" src={optimizedImage(data.band_image_url || avatarPlaceholder(data.band_name), 200)} alt={data.band_name} className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-semibold text-white print:text-black truncate">{data.band_name}</p>
            <p className="text-[11px] font-semibold text-violet-400 print:text-violet-700 uppercase tracking-wider">
              {scope === 'band' ? 'Riders' : RIDER_TYPE_LABELS[data.riders[0]?.type] ?? 'Document'}
            </p>
          </div>
          <button onClick={async () => {
              // PDF-pagina's worden pas getekend als ze in beeld komen — voor
              // het printen eerst allemaal.
              if (data.riders.some(r => r.files.some(isPdf))) {
                try {
                  const { renderAllPdfPages } = await import('@components/PdfPages');
                  await renderAllPdfPages();
                } catch { /* toch printen */ }
              }
              window.print();
            }}
            className="no-print ml-auto shrink-0 flex items-center gap-1.5 text-xs text-slate-400 hover:text-white border border-white/10 hover:border-white/20 rounded-lg px-3 py-1.5 transition-colors">
            <Printer size={13} /> Printen
          </button>
        </header>

        {data.riders.length === 0 ? (
          <p className="text-sm text-slate-500">Deze band heeft nog geen riders gedeeld.</p>
        ) : (
          <>
            {multiple && (
              <nav className="no-print flex flex-wrap gap-2 mb-8" aria-label="Inhoud">
                {data.riders.map(r => (
                  <a key={r.id} href={`#rider-${r.id}`}
                    className="text-xs text-slate-300 hover:text-white bg-white/5 border border-white/10 hover:border-violet-500/40 rounded-full px-3 py-1.5 transition-colors">
                    {r.title}
                  </a>
                ))}
              </nav>
            )}
            <div className="space-y-12 print:space-y-8">
              {data.riders.map((r, i) => (
                <div key={r.id} className={i > 0 ? 'pt-10 border-t border-white/10 print:border-slate-300 print:break-before-page' : ''}>
                  <RiderSection rider={r} showType={scope === 'band'} />
                </div>
              ))}
            </div>
          </>
        )}

        <p className="no-print text-[11px] text-slate-600 mt-12 text-center">
          Gedeeld via <span className="text-violet-400">h-orbit</span>
        </p>
      </div>
    </div>
  );
}
