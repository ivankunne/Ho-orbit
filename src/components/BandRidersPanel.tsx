import { useState, useEffect, useRef } from 'react';
import { FileText, Plus, X, Loader2, Trash2, Pencil, Share2, Check, Upload, Link2, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useToast } from '@components/Toast';
import EmptyState from '@components/EmptyState';
import ConfirmDialog from '@components/ConfirmDialog';
import {
  type BandRider, type BandRiderFile, type RiderType,
  getBandRiders, createRider, updateRider, deleteRider,
  getRiderFiles, uploadRiderFile, deleteRiderFile,
  getBandRiderShareToken, regenerateBandRiderShareToken, bandRidersShareUrl, riderShareSlug, riderShareNamePart,
} from '@services/riderService';

const RIDER_TYPES: { value: RiderType; label: string; plural: string }[] = [
  { value: 'technical', label: 'Technische rider', plural: 'Technische riders' },
  { value: 'hospitality', label: 'Hospitality rider', plural: 'Hospitality riders' },
  { value: 'stage_plot', label: 'Stageplot', plural: 'Stageplots' },
  { value: 'input_list', label: 'Inputlijst', plural: 'Inputlijsten' },
  { value: 'lighting', label: 'Lichtrider', plural: 'Lichtriders' },
  { value: 'other', label: 'Overig document', plural: 'Overige documenten' },
];

const MAX_FILE_MB = 20;
const isPdfFile = (f: { type?: string | null; name: string }) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isPdfRow = (f: BandRiderFile) => f.file_type === 'application/pdf' || /\.pdf$/i.test(f.file_name);

/** Rider-type raden uit de bestandsnaam ("Hospitality rider 2026.pdf" → hospitality). */
function guessType(name: string): RiderType {
  const n = name.toLowerCase();
  if (/hosp|catering|kleedkamer|dressing/.test(n)) return 'hospitality';
  if (/stage ?plot|stageplot|podium|plot/.test(n)) return 'stage_plot';
  if (/input|patch|kanalen|channel/.test(n)) return 'input_list';
  if (/licht|light/.test(n)) return 'lighting';
  if (/tech|rider|backline|sound|geluid/.test(n)) return 'technical';
  return 'other';
}

/** "tech_rider-2026_v2.pdf" → "Tech rider 2026 v2" */
function titleFromFileName(name: string): string {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Rider';
}

interface Props {
  bandId: string;
  bandName: string;
  isAdmin: boolean;
  userId?: string;
}

export default function BandRidersPanel({ bandId, bandName, isAdmin, userId }: Props) {
  const addToast = useToast();
  const [riders, setRiders] = useState<BandRider[]>([]);
  const [files, setFiles] = useState<Record<string, BandRiderFile[]>>({});
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ type: 'technical' as RiderType, title: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const replaceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const newUploadRef = useRef<HTMLInputElement>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [bandToken, setBandToken] = useState<string | null>(null);
  const [bandLinkCopied, setBandLinkCopied] = useState(false);
  const [editingLink, setEditingLink] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string; description: string; confirmLabel?: string; destructive?: boolean; onConfirm: () => void | Promise<void>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getBandRiders(bandId).then(async list => {
      const filesByRider: Record<string, BandRiderFile[]> = {};
      await Promise.all(list.map(async r => { filesByRider[r.id] = await getRiderFiles(r.id); }));
      if (cancelled) return;
      setRiders(list);
      setFiles(filesByRider);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [bandId]);

  // Eén link voor alle riders (alleen owner/admin mag hem zien).
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    getBandRiderShareToken(bandId).then(t => { if (!cancelled) setBandToken(t); });
    return () => { cancelled = true; };
  }, [bandId, isAdmin]);

  const bandShareUrl = bandToken ? bandRidersShareUrl(bandToken) : '';
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copyBandLink() {
    try {
      await navigator.clipboard.writeText(bandShareUrl);
      setBandLinkCopied(true);
      setTimeout(() => setBandLinkCopied(false), 2000);
    } catch {
      addToast('Kopiëren lukte niet — houd de link ingedrukt om hem te kopiëren.', 'info');
    }
  }

  async function shareBandLink() {
    try {
      await navigator.share({ title: `${bandName} — riders`, text: `De riders van ${bandName}:`, url: bandShareUrl });
    } catch { /* geannuleerd */ }
  }

  function startEditLink() {
    setLinkName((bandToken && riderShareNamePart(bandToken)) || riderShareSlug(bandName));
    setEditingLink(true);
  }

  function saveLink() {
    const slug = riderShareSlug(linkName);
    setConfirmDialog({
      title: 'Link aanpassen',
      description: `Je link wordt h-orbit.nl/riders/${slug}-…… (met een nieuwe code). De huidige link werkt daarna niet meer — ook niet bij festivals die hem al hebben.`,
      confirmLabel: 'Aanpassen', destructive: false,
      onConfirm: async () => {
        const token = await regenerateBandRiderShareToken(bandId, slug);
        if (!token) { addToast('Link aanpassen mislukt', 'error'); return; }
        setBandToken(token);
        setEditingLink(false);
        addToast('Nieuwe link klaar — stuur hem opnieuw naar festivals die de oude hadden', 'success', 6000);
      },
    });
  }

  function checkFile(file: File): boolean {
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      addToast(`Dit bestand is groter dan ${MAX_FILE_MB} MB. Verklein het of sla het op als kleinere PDF.`, 'info', 6000);
      return false;
    }
    if (!isPdfFile(file) && !(file.type || '').startsWith('image/')) {
      addToast('Upload een PDF of een foto. Een Word-bestand? Sla het eerst op als PDF.', 'info', 6000);
      return false;
    }
    return true;
  }

  // Eén stap: bestand kiezen → type en titel zijn al ingevuld → opslaan.
  function pickNewRider(file: File) {
    if (!checkFile(file)) return;
    setEditingId(null);
    setPendingFile(file);
    setForm({ type: guessType(file.name), title: titleFromFileName(file.name), description: '' });
    setShowModal(true);
  }

  function closeModal() {
    setShowModal(false);
    setPendingFile(null);
  }

  function openCreate() {
    setPendingFile(null);
    setEditingId(null);
    setForm({ type: 'technical', title: '', description: '' });
    setShowModal(true);
  }

  function openEdit(r: BandRider) {
    setPendingFile(null);
    setEditingId(r.id);
    setForm({ type: r.type, title: r.title, description: r.description || '' });
    setShowModal(true);
  }

  async function handleSave() {
    if (!form.title.trim() || !userId) return;
    setSaving(true);
    if (editingId) {
      const updates = { type: form.type, title: form.title.trim(), description: form.description.trim() || null };
      const ok = await updateRider(editingId, updates);
      setSaving(false);
      if (!ok) { addToast('Bijwerken mislukt', 'error'); return; }
      setRiders(prev => prev.map(r => r.id === editingId ? { ...r, ...updates } : r));
      addToast('Rider bijgewerkt', 'success');
    } else {
      const rider = await createRider(bandId, form.type, form.title.trim(), form.description.trim(), userId);
      if (!rider) { setSaving(false); addToast('Aanmaken mislukt', 'error'); return; }
      let riderFiles: BandRiderFile[] = [];
      if (pendingFile) {
        const uploaded = await uploadRiderFile(pendingFile, rider.id, userId);
        if (!uploaded) {
          // Geen halve rider zonder bestand achterlaten.
          await deleteRider(rider.id);
          setSaving(false);
          addToast('Uploaden mislukt. Probeer het opnieuw.', 'error');
          return;
        }
        riderFiles = [uploaded];
      }
      setSaving(false);
      setRiders(prev => [...prev, rider]);
      setFiles(prev => ({ ...prev, [rider.id]: riderFiles }));
      addToast(pendingFile ? 'Rider staat online — hij zit in je deel-link' : 'Rider aangemaakt', 'success');
    }
    closeModal();
  }

  function handleDelete(riderId: string) {
    setConfirmDialog({
      title: 'Rider verwijderen', description: 'Weet je zeker dat je deze rider wilt verwijderen? Alle bestanden gaan verloren.',
      onConfirm: async () => {
        setDeletingId(riderId);
        const ok = await deleteRider(riderId);
        setDeletingId(null);
        if (!ok) { addToast('Verwijderen mislukt', 'error'); return; }
        setRiders(prev => prev.filter(r => r.id !== riderId));
      },
    });
  }

  async function handleUpload(riderId: string, file: File) {
    if (!userId || !checkFile(file)) return;
    setUploadingId(riderId);
    const uploaded = await uploadRiderFile(file, riderId, userId);
    setUploadingId(null);
    if (!uploaded) { addToast('Uploaden mislukt', 'error'); return; }
    setFiles(prev => ({ ...prev, [riderId]: [...(prev[riderId] ?? []), uploaded] }));
  }

  // Nieuwe versie: nieuw bestand erin, het oude van dezelfde soort (PDF of
  // afbeelding) eruit. De deel-link blijft gewoon hetzelfde.
  async function handleReplace(riderId: string, file: File) {
    if (!userId || !checkFile(file)) return;
    setUploadingId(riderId);
    const uploaded = await uploadRiderFile(file, riderId, userId);
    if (!uploaded) { setUploadingId(null); addToast('Uploaden mislukt', 'error'); return; }
    const newIsPdf = isPdfFile(file);
    const old = (files[riderId] ?? []).filter(f => isPdfRow(f) === newIsPdf);
    await Promise.all(old.map(f => deleteRiderFile(f.id, f.file_url)));
    await updateRider(riderId, {}); // updated_at bijwerken
    setUploadingId(null);
    setFiles(prev => ({ ...prev, [riderId]: [...(prev[riderId] ?? []).filter(f => !old.some(o => o.id === f.id)), uploaded] }));
    addToast('Nieuwe versie staat online — je link blijft hetzelfde', 'success', 5000);
  }

  async function handleDeleteFile(riderId: string, file: BandRiderFile) {
    const ok = await deleteRiderFile(file.id, file.file_url);
    if (!ok) { addToast('Verwijderen mislukt', 'error'); return; }
    setFiles(prev => ({ ...prev, [riderId]: (prev[riderId] ?? []).filter(f => f.id !== file.id) }));
  }

  const grouped = RIDER_TYPES
    .map(t => ({ ...t, riders: riders.filter(r => r.type === t.value) }))
    .filter(g => g.riders.length > 0);

  if (loading) {
    return <div className="flex items-center justify-center py-16"><Loader2 size={22} className="animate-spin text-violet-400" /></div>;
  }

  return (
    <div className="flex-1 overflow-y-auto px-6 lg:px-10 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2"><FileText size={20} className="text-violet-400" /> Riders</h2>
          <p className="text-sm text-slate-500 mt-0.5">Technische en hospitality-informatie voor organisatoren</p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={openCreate} title="Rider zonder bestand (alleen tekst)"
              className="p-2 rounded-xl border border-white/10 text-slate-400 hover:text-white hover:border-white/20 transition-colors">
              <Plus size={15} />
            </button>
            <button onClick={() => newUploadRef.current?.click()}
              className="flex items-center gap-2 bg-violet-600 hover:bg-violet-500 text-white font-semibold px-4 py-2 rounded-xl transition-colors text-sm">
              <Upload size={15} /> Rider uploaden
            </button>
            <input ref={newUploadRef} type="file" accept=".pdf,application/pdf,image/*" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) pickNewRider(f); e.target.value = ''; }} />
          </div>
        )}
      </div>

      {isAdmin && bandToken && riders.length > 0 && (
        <div className="bg-violet-600/10 border border-violet-500/25 rounded-2xl p-4 mb-6">
          <p className="font-semibold text-white flex items-center gap-2 text-sm"><Link2 size={15} className="text-violet-400" /> Deel je riders</p>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Eén link voor festivals en organisatoren. Ze zien alleen jullie riders en bestanden — geen account nodig, verder niets van de band.
          </p>
          <div className="mt-3 bg-black/25 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-300 font-mono truncate select-all">
            {bandShareUrl.replace(/^https?:\/\//, '')}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button onClick={copyBandLink}
              className="flex items-center gap-1.5 bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs px-3.5 py-2 rounded-lg transition-colors">
              {bandLinkCopied ? <><Check size={13} /> Gekopieerd</> : <><Copy size={13} /> Kopieer link</>}
            </button>
            {canNativeShare && (
              <button onClick={shareBandLink}
                className="flex items-center gap-1.5 bg-white/10 hover:bg-white/15 text-white text-xs px-3.5 py-2 rounded-lg transition-colors">
                <Share2 size={13} /> Rider delen
              </button>
            )}
            <a href={bandShareUrl} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-1.5 border border-white/10 hover:border-white/20 text-slate-300 hover:text-white text-xs px-3.5 py-2 rounded-lg transition-colors">
              <ExternalLink size={13} /> Bekijk zoals een festival
            </a>
          </div>
          {editingLink ? (
            <div className="mt-4 pt-4 border-t border-white/10">
              <label htmlFor="rider-link-name" className="block text-xs font-medium text-slate-300 mb-1.5">Naam in de link</label>
              <input id="rider-link-name" type="text" value={linkName} maxLength={60}
                onChange={e => setLinkName(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-violet-500/50 transition-colors" />
              <p className="text-[11px] text-slate-500 mt-1.5 break-all">
                h-orbit.nl/riders/<span className="text-slate-300">{riderShareSlug(linkName)}</span>-<span className="text-slate-600">code</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                De korte code erachter zorgt dat niemand jullie riders kan vinden door de naam te raden. De huidige link stopt met werken.
              </p>
              <div className="flex gap-2 mt-3">
                <button onClick={saveLink}
                  className="bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs px-3.5 py-2 rounded-lg transition-colors">
                  Opslaan
                </button>
                <button onClick={() => setEditingLink(false)}
                  className="border border-white/10 hover:border-white/20 text-slate-300 hover:text-white text-xs px-3.5 py-2 rounded-lg transition-colors">
                  Annuleren
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 mt-3 leading-relaxed">
              Deze link blijft altijd hetzelfde, ook als je riders aanpast — festivals kunnen hem bewaren.{' '}
              <button onClick={startEditLink} className="text-violet-400 hover:text-violet-300 underline underline-offset-2 transition-colors">
                Link aanpassen
              </button>
            </p>
          )}
        </div>
      )}

      {riders.length === 0 ? (
        <EmptyState
          title="Nog geen riders"
          subtitle={isAdmin ? 'Upload je bestaande rider (PDF of foto). Festivals lezen hem daarna direct via je h-orbit-link.' : 'Er zijn nog geen riders toegevoegd.'}
          action={isAdmin ? { label: 'Rider uploaden', onClick: () => newUploadRef.current?.click() } : undefined}
        />
      ) : (
        <div className="space-y-6">
          {grouped.map(g => (
            <div key={g.value}>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
                {g.riders.length > 1 ? g.plural : g.label}
              </p>
              <div className="space-y-2">
                {g.riders.map(r => (
                  <div key={r.id} className="bg-white/4 border border-white/8 rounded-xl p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-white">{r.title}</p>
                        {r.description && <p className="text-sm text-slate-400 mt-1 leading-relaxed">{r.description}</p>}
                      </div>
                      {isAdmin && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button onClick={() => openEdit(r)} title="Bewerken" className="p-1.5 text-slate-500 hover:text-white hover:bg-white/8 rounded-lg transition-colors"><Pencil size={14} /></button>
                          <button onClick={() => handleDelete(r.id)} disabled={deletingId === r.id} title="Verwijderen" className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors disabled:opacity-50">
                            {deletingId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 mt-3">
                      {(files[r.id] ?? []).map(f => (
                        <div key={f.id} className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg pl-2.5 pr-1.5 py-1.5 text-xs">
                          <a href={f.file_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors truncate max-w-[160px]">
                            <FileText size={12} className="shrink-0" /> <span className="truncate">{f.file_name}</span>
                          </a>
                          {isAdmin && (
                            <button onClick={() => handleDeleteFile(r.id, f)} className="text-slate-600 hover:text-red-400 transition-colors shrink-0 p-0.5"><X size={11} /></button>
                          )}
                        </div>
                      ))}
                      {isAdmin && (
                        <>
                          <button onClick={() => fileInputRefs.current[r.id]?.click()} disabled={uploadingId === r.id}
                            className="flex items-center gap-1.5 text-xs text-violet-400 hover:text-violet-300 border border-dashed border-violet-500/30 hover:border-violet-500/50 rounded-lg px-2.5 py-1.5 transition-colors disabled:opacity-50">
                            {uploadingId === r.id ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Bestand toevoegen
                          </button>
                          <input
                            ref={el => { fileInputRefs.current[r.id] = el; }}
                            type="file" accept=".pdf,application/pdf,image/*" className="hidden"
                            onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(r.id, f); e.target.value = ''; }}
                          />
                          {(files[r.id] ?? []).length > 0 && (
                            <>
                              <button onClick={() => replaceInputRefs.current[r.id]?.click()} disabled={uploadingId === r.id}
                                title="Vervang het bestand door een nieuwere versie — de link blijft hetzelfde"
                                className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white border border-white/10 hover:border-white/20 rounded-lg px-2.5 py-1.5 transition-colors disabled:opacity-50">
                                <RefreshCw size={12} /> Nieuwe versie
                              </button>
                              <input
                                ref={el => { replaceInputRefs.current[r.id] = el; }}
                                type="file" accept=".pdf,application/pdf,image/*" className="hidden"
                                onChange={e => { const f = e.target.files?.[0]; if (f) handleReplace(r.id, f); e.target.value = ''; }}
                              />
                            </>
                          )}
                        </>
                      )}
                    </div>

                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-sm" onClick={closeModal}>
          <div className="bg-[#1e1a30] border border-white/10 rounded-t-2xl sm:rounded-2xl p-6 w-full sm:max-w-md shadow-2xl max-h-[90dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold text-white">{editingId ? 'Rider bewerken' : pendingFile ? 'Rider uploaden' : 'Rider toevoegen'}</h2>
              <button onClick={closeModal} className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/8 transition-colors"><X size={16} /></button>
            </div>
            <div className="space-y-4">
              {pendingFile && (
                <div className="flex items-center gap-2.5 bg-violet-600/10 border border-violet-500/25 rounded-xl px-3 py-2.5">
                  <FileText size={16} className="text-violet-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-white truncate">{pendingFile.name}</p>
                    <p className="text-[11px] text-slate-500">{(pendingFile.size / (1024 * 1024)).toFixed(1)} MB · controleer type en titel</p>
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">Type</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {RIDER_TYPES.map(t => (
                    <button key={t.value} type="button" onClick={() => setForm(f => ({ ...f, type: t.value }))}
                      className={`text-xs px-3 py-2 rounded-lg border transition-all text-left ${form.type === t.value ? 'bg-violet-600/20 border-violet-500 text-white font-semibold' : 'bg-white/5 border-white/10 text-slate-400 hover:border-white/25'}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">Titel *</label>
                <input type="text" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  placeholder="bijv. Technical Rider 2026"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-violet-500/50 transition-colors" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">{pendingFile ? 'Korte toelichting (optioneel)' : 'Beschrijving'}</label>
                <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={3} placeholder="Optioneel…"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-violet-500/50 transition-colors resize-none" />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={closeModal} className="flex-1 px-4 py-2.5 rounded-xl border border-white/10 text-slate-300 hover:text-white hover:border-white/20 transition-colors text-sm">Annuleren</button>
              <button onClick={handleSave} disabled={saving || !form.title.trim()}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold transition-colors disabled:opacity-50 text-sm">
                {saving ? <Loader2 size={14} className="animate-spin" /> : pendingFile ? <Upload size={14} /> : <Plus size={14} />} {pendingFile ? (saving ? 'Uploaden…' : 'Uploaden') : 'Opslaan'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmDialog}
        onOpenChange={open => { if (!open) setConfirmDialog(null); }}
        title={confirmDialog?.title ?? ''}
        description={confirmDialog?.description ?? ''}
        confirmLabel={confirmDialog?.confirmLabel}
        destructive={confirmDialog?.destructive}
        onConfirm={() => confirmDialog?.onConfirm()}
      />
    </div>
  );
}
