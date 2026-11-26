import { useEffect, useState } from 'react';
import { useParams, Link, Navigate } from 'react-router-dom';
import { ChevronLeft, Play, Pause, Heart, Share2, Loader2, Music, Disc3 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { usePlayer } from '@context/PlayerContext';
import { useAppState } from '@context/AppStateContext';
import { useToast } from '@components/Toast';
import UserAvatar from '@components/UserAvatar';
import GenreBadge from '@components/GenreBadge';
import { coverPlaceholder } from '@utils/placeholder';
import { formatPlays } from '@utils/format';
import { shareContent, buildShareUrl } from '@utils/share';
import { mapTrack, type UploadedTrack } from '@services/uploadService';
import { getAlbum, type Album } from '@services/albumService';
import Seo from '@components/Seo';
import { absoluteUrl, clampDescription } from '@lib/seo';
import { optimizedImage } from '@lib/image';
import { fetchArtistSongs, findBySongSlug, resolveTrackPath, songSlug } from '@lib/trackLinks';

interface TrackArtist {
  name: string;
  path: string | null;
  image: string | null;
}

/**
 * Openbare pagina voor één nummer — het doel van de deelknop in de speler.
 * Alleen goedgekeurde, openbare nummers; al het andere is "niet gevonden".
 */
type ArtistRow = { id: number; slug: string | null; name: string; image_url: string | null; profile_id: string | null };
const ARTIST_COLS = 'id, slug, name, image_url, profile_id';

/** Same lookup order as ArtistDetailPage: slug, then numeric id, then username. */
async function findArtist(slug: string): Promise<ArtistRow | null> {
  const bySlug = await supabase.from('artists').select(ARTIST_COLS).eq('slug', slug).maybeSingle();
  if (bySlug.data) return bySlug.data as ArtistRow;
  if (/^\d+$/.test(slug)) {
    const byId = await supabase.from('artists').select(ARTIST_COLS).eq('id', slug).maybeSingle();
    if (byId.data) return byId.data as ArtistRow;
  }
  const { data: profile } = await supabase.from('profiles').select('id').eq('username', slug).maybeSingle();
  if (!profile) return null;
  const byProfile = await supabase.from('artists').select(ARTIST_COLS).eq('profile_id', profile.id).maybeSingle();
  return (byProfile.data as ArtistRow) ?? null;
}

/** Old share links: /tracks/<id> → the song's /artists/<artist>/<song> page. */
export function TrackIdRedirect() {
  const { id } = useParams<{ id: string }>();
  const [target, setTarget] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      // tracks.id is a bigint — a non-numeric id would 22P02 instead of miss.
      if (!id || !/^\d+$/.test(id)) { setMissing(true); return; }
      const { data } = await supabase
        .from('tracks')
        .select('id, title, uploaded_by')
        .eq('id', id)
        .eq('upload_status', 'approved')
        .eq('is_private', false)
        .maybeSingle();
      if (!active) return;
      const path = data ? await resolveTrackPath(data) : null;
      if (!active) return;
      // resolveTrackPath falls back to this very URL — don't loop on it.
      if (path && !path.startsWith('/tracks/')) setTarget(path);
      else setMissing(true);
    })();
    return () => { active = false; };
  }, [id]);

  if (target) return <Navigate to={target} replace />;
  if (missing) return <TrackNotFound />;
  return <PageSpinner />;
}

function PageSpinner() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Loader2 size={28} className="animate-spin text-violet-400" />
    </div>
  );
}

function TrackNotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-6">
      <Seo title="Nummer niet gevonden" noindex />
      <Music size={32} className="text-slate-600 mb-3" />
      <p className="text-slate-300 font-medium">Nummer niet gevonden</p>
      <p className="text-slate-500 text-sm mt-1">Het is misschien verwijderd of nog niet openbaar.</p>
      <Link to="/" className="text-violet-400 hover:underline text-sm mt-3">Ontdek andere muziek</Link>
    </div>
  );
}

export default function TrackDetailPage() {
  const { slug, trackSlug } = useParams<{ slug: string; trackSlug: string }>();
  const [track, setTrack] = useState<UploadedTrack | null>(null);
  const [artist, setArtist] = useState<TrackArtist | null>(null);
  const [album, setAlbum] = useState<Album | null>(null);
  const [canonicalPath, setCanonicalPath] = useState('');
  const [loading, setLoading] = useState(true);

  const { playTrack, track: currentTrack, isPlaying, setIsPlaying } = usePlayer();
  const { likedTracks, toggleLike } = useAppState();
  const addToast = useToast();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setTrack(null);
    setArtist(null);
    setAlbum(null);

    (async () => {
      if (!slug || !trackSlug) { setLoading(false); return; }

      // Songs hang off the uploader's profile, not tracks.artist_id (null for uploads).
      const a = await findArtist(slug);
      if (!active) return;
      if (!a?.profile_id) { setLoading(false); return; }

      const songs = await fetchArtistSongs(a.profile_id);
      if (!active) return;
      const row = findBySongSlug(songs, trackSlug);
      if (!row) { setLoading(false); return; }

      const t = mapTrack(row);
      const albumRow = t.albumId ? await getAlbum(t.albumId) : null;
      if (!active) return;

      const artistPath = `/artists/${a.slug || a.id}`;
      setTrack(t);
      setArtist({
        name: (t.artist || '').trim() || a.name.trim() || 'Onbekende artiest',
        path: artistPath,
        image: a.image_url,
      });
      setCanonicalPath(`${artistPath}/${songSlug(row, songs)}`);
      setAlbum(albumRow);
      setLoading(false);
    })();

    return () => { active = false; };
  }, [slug, trackSlug]);

  if (loading) return <PageSpinner />;
  if (!track) return <TrackNotFound />;

  const trackPath = canonicalPath;
  const artistName = artist?.name ?? track.artist;
  const cover = track.cover || coverPlaceholder(track.title);
  const isCurrent = String(currentTrack?.id) === String(track.id);
  const isThisPlaying = isCurrent && isPlaying;
  const liked = likedTracks.some((l: unknown) => String(l) === String(track.id));

  function handlePlay() {
    if (isCurrent) setIsPlaying(!isPlaying);
    else playTrack(track, [track]);
  }

  async function handleShare() {
    const result = await shareContent({
      title: track!.title,
      text: `Luister naar "${track!.title}" van ${artistName} op H-Orbit`,
      url: buildShareUrl(trackPath),
    });
    if (result === 'copied') addToast('Link gekopieerd naar klembord', 'success');
    else if (result === 'error') addToast('Delen mislukt', 'error');
  }

  return (
    <div className="max-w-3xl mx-auto px-4 lg:px-6 py-6">
      <Seo
        title={`${track.title} — ${artistName}`}
        description={clampDescription(
          track.description?.trim()
            || `Luister naar ${track.title} van ${artistName} op H-orbit, het platform voor Nederlandse artiesten.`,
        )}
        path={trackPath}
        image={track.cover || undefined}
        type="music.song"
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'MusicRecording',
          name: track.title,
          url: absoluteUrl(trackPath),
          ...(track.cover ? { image: track.cover } : {}),
          ...(track.genre ? { genre: track.genre } : {}),
          ...(track.isrc ? { isrcCode: track.isrc } : {}),
          byArtist: {
            '@type': 'MusicGroup',
            name: artistName,
            ...(artist?.path ? { url: absoluteUrl(artist.path) } : {}),
          },
          ...(album ? { inAlbum: { '@type': 'MusicAlbum', name: album.title, url: absoluteUrl(`/albums/${album.id}`) } } : {}),
        }}
      />

      <button onClick={() => history.back()} className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white mb-6 transition-colors">
        <ChevronLeft size={16} /> Terug
      </button>

      <div className="flex flex-col sm:flex-row gap-5 sm:gap-6">
        <img
          decoding="async"
          src={optimizedImage(cover, 256)}
          onError={e => { (e.target as HTMLImageElement).src = coverPlaceholder(track.title); }}
          alt={track.title}
          className="w-full max-w-[280px] sm:w-56 aspect-square mx-auto sm:mx-0 rounded-2xl object-cover shrink-0 shadow-2xl shadow-black/40"
        />

        <div className="flex-1 min-w-0 flex flex-col justify-end">
          <p className="text-xs font-semibold text-violet-400 uppercase tracking-wider mb-2">Nummer</p>
          <h1 className="text-2xl lg:text-4xl font-bold text-white mb-3 break-words">{track.title}</h1>

          {artist?.path ? (
            <Link to={artist.path} className="flex items-center gap-2 mb-3 hover:opacity-80 transition-opacity w-fit">
              <UserAvatar src={artist.image} name={artistName} size={24} />
              <span className="text-sm font-medium text-slate-200">{artistName}</span>
            </Link>
          ) : (
            <p className="text-sm font-medium text-slate-200 mb-3">{artistName}</p>
          )}

          <div className="flex items-center gap-2 text-sm text-slate-500 flex-wrap">
            {track.genre && <GenreBadge genre={track.genre} />}
            {track.duration && <span>{track.duration}</span>}
            {(track.plays ?? 0) > 0 && <><span>·</span><span>{formatPlays(track.plays)} streams</span></>}
            {track.explicit && <span className="text-[10px] font-bold bg-slate-700 text-slate-300 px-1.5 py-0.5 rounded">E</span>}
          </div>

          {album && (
            <Link
              to={`/albums/${album.id}`}
              className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors mt-3 w-fit"
            >
              <Disc3 size={14} /> Van het album <span className="text-slate-200 font-medium">{album.title}</span>
            </Link>
          )}

          <div className="flex items-center gap-2 mt-5">
            <button
              onClick={handlePlay}
              className="flex items-center gap-2 bg-violet-600 hover:bg-violet-500 text-white font-semibold px-5 py-2.5 rounded-xl transition-colors"
            >
              {isThisPlaying ? <Pause size={16} fill="white" /> : <Play size={16} fill="white" />}
              {isThisPlaying ? 'Pauzeren' : 'Afspelen'}
            </button>
            <button
              onClick={() => toggleLike(track.id as unknown as number)}
              aria-label={liked ? 'Niet meer leuk vinden' : 'Leuk vinden'}
              aria-pressed={liked}
              className={`p-2.5 rounded-xl border border-white/10 transition-colors ${liked ? 'text-violet-400' : 'text-slate-400 hover:text-white'}`}
            >
              <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={handleShare}
              aria-label="Delen"
              className="p-2.5 rounded-xl border border-white/10 text-slate-400 hover:text-white transition-colors"
            >
              <Share2 size={18} />
            </button>
          </div>
        </div>
      </div>

      {track.description?.trim() && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold text-slate-300 mb-2">Over dit nummer</h2>
          <p className="text-sm text-slate-400 leading-relaxed whitespace-pre-line">{track.description.trim()}</p>
        </section>
      )}

      {track.lyrics?.trim() && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold text-slate-300 mb-2">Songtekst</h2>
          <p className="text-sm text-slate-400 leading-relaxed whitespace-pre-line">{track.lyrics.trim()}</p>
        </section>
      )}
    </div>
  );
}
