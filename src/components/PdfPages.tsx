import { useEffect, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Loader2, Download } from 'lucide-react';

GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PAGES = 40;
const MAX_PIXEL_WIDTH = 1600; // scherp genoeg om in te zoomen, zonder telefoongeheugen op te blazen

/**
 * Registry zodat de Printen-knop eerst álle pagina's kan laten tekenen —
 * normaal tekenen we pas als een pagina in beeld komt.
 */
const renderAllFns = new Set<() => Promise<void>>();
export async function renderAllPdfPages() {
  await Promise.all([...renderAllFns].map(fn => fn().catch(() => {})));
}

/**
 * Toont een PDF als pagina's in de pagina zelf (pdf.js), zodat een festival
 * de rider direct leest — ook op telefoons, die PDF's in een iframe niet
 * tonen. Pagina's worden getekend zodra ze (bijna) in beeld komen.
 */
export default function PdfPages({ url, fileName }: { url: string; fileName: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [pages, setPages] = useState<{ ratio: number }[]>([]);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const rendered = useRef<Map<number, Promise<void>>>(new Map());

  // Document laden en per pagina de verhouding ophalen (voor placeholders).
  useEffect(() => {
    let cancelled = false;
    const task = getDocument({ url });
    task.promise.then(async doc => {
      if (cancelled) return; // cleanup hieronder ruimt de taak op
      docRef.current = doc;
      const count = Math.min(doc.numPages, MAX_PAGES);
      const ratios: { ratio: number }[] = [];
      for (let i = 1; i <= count; i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        ratios.push({ ratio: vp.height / vp.width });
      }
      if (cancelled) return;
      setPages(ratios);
      setState('ready');
    }).catch(() => { if (!cancelled) setState('error'); });
    return () => {
      cancelled = true;
      task.destroy().catch(() => {});
      docRef.current = null;
      rendered.current.clear();
    };
  }, [url]);

  function renderPage(index: number): Promise<void> {
    const existing = rendered.current.get(index);
    if (existing) return existing;
    const p = (async () => {
      const doc = docRef.current;
      const canvas = canvasRefs.current[index];
      if (!doc || !canvas) return;
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const cssWidth = containerRef.current?.clientWidth || 600;
      const target = Math.min(cssWidth * (window.devicePixelRatio || 1), MAX_PIXEL_WIDTH);
      const viewport = page.getViewport({ scale: target / base.width });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
    })();
    rendered.current.set(index, p);
    p.catch(() => rendered.current.delete(index));
    return p;
  }

  // Tekenen zodra een pagina in de buurt van het scherm komt.
  useEffect(() => {
    if (state !== 'ready') return;
    const io = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (e.isIntersecting) {
          const i = Number((e.target as HTMLElement).dataset.index);
          renderPage(i);
          io.unobserve(e.target);
        }
      }
    }, { rootMargin: '800px 0px' });
    canvasRefs.current.forEach(c => c && io.observe(c));

    const renderAll = () => Promise.all(pages.map((_, i) => renderPage(i))).then(() => {});
    renderAllFns.add(renderAll);
    return () => { io.disconnect(); renderAllFns.delete(renderAll); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, pages]);

  const download = (
    <a href={url} target="_blank" rel="noopener noreferrer" download={fileName}
      className="no-print inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white border border-white/10 hover:border-white/20 rounded-lg px-3 py-1.5 transition-colors">
      <Download size={13} /> {fileName}
    </a>
  );

  if (state === 'error') {
    return (
      <div className="rounded-xl border border-white/10 bg-white/5 p-4">
        <p className="text-sm text-slate-300 mb-3">Dit bestand kan hier niet worden getoond. Open of download het:</p>
        {download}
      </div>
    );
  }

  return (
    <div ref={containerRef}>
      {state === 'loading' ? (
        <div className="aspect-[1/1.414] w-full rounded-xl border border-white/10 bg-white/5 flex items-center justify-center">
          <Loader2 size={22} className="animate-spin text-violet-400" />
        </div>
      ) : (
        <div className="space-y-3">
          {pages.map((p, i) => (
            <canvas
              key={i}
              ref={el => { canvasRefs.current[i] = el; }}
              data-index={i}
              aria-label={`${fileName} — pagina ${i + 1} van ${pages.length}`}
              role="img"
              className="block w-full rounded-lg bg-white shadow-lg shadow-black/30 print:shadow-none print:break-inside-avoid"
              style={{ aspectRatio: `1 / ${p.ratio}` }}
            />
          ))}
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-2 flex-wrap">
        {download}
        {state === 'ready' && pages.length > 1 && (
          <span className="no-print text-[11px] text-slate-500">{pages.length} pagina's</span>
        )}
      </div>
    </div>
  );
}
