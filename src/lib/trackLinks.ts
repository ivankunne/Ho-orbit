import { supabase } from '@/lib/supabase';
import { toSlug } from '@utils/artistHelpers';

/**
 * Song URLs are /artists/<artist-slug>/<song-slug>. The song slug is derived
 * from the title (no DB column), so two songs by one artist with the same
 * title would collide: the oldest keeps the bare slug, later ones get "-<id>".
 */

type TrackRef = { id: string | number; title: string };

function baseSlug(t: TrackRef): string {
  return toSlug(t.title || '') || 'nummer';
}

/** Slug for `track` among all songs by the same artist. */
export function songSlug(track: TrackRef, siblings: TrackRef[] = []): string {
  const base = baseSlug(track);
  const firstWithSlug = [...siblings, track]
    .filter(t => baseSlug(t) === base)
    .sort((a, b) => Number(a.id) - Number(b.id))[0];
  return String(firstWithSlug.id) === String(track.id) ? base : `${base}-${track.id}`;
}

/** The track among `tracks` that `slug` points at, or null. */
export function findBySongSlug<T extends TrackRef>(tracks: T[], slug: string): T | null {
  return tracks.find(t => songSlug(t, tracks) === slug) ?? null;
}

/** Public, approved songs by one uploader — what the slug is resolved against. */
export async function fetchArtistSongs(uploaderId: string) {
  const { data } = await supabase
    .from('tracks')
    .select('*')
    .eq('uploaded_by', uploaderId)
    .eq('upload_status', 'approved')
    .eq('is_private', false)
    .order('id', { ascending: true });
  return (data ?? []) as Record<string, unknown>[] as (Record<string, unknown> & TrackRef)[];
}

type ShareableTrack = {
  id: string | number;
  title: string;
  artist?: string | null;
  artist_name?: string | null;
  uploaded_by?: string | null;
  uploadedBy?: string | number | null;
};

/**
 * Best guess without a query: artist slugs are toSlug(name), same as the
 * artists.slug backfill. Used only until resolveTrackPath() has answered.
 */
export function guessTrackPath(track: ShareableTrack): string {
  const artistSlug = toSlug(String(track.artist || track.artist_name || '')) || 'artiest';
  return `/artists/${artistSlug}/${baseSlug(track)}`;
}

/** Canonical page path for a track, e.g. "/artists/tete2tete/beleven". */
export async function resolveTrackPath(track: ShareableTrack): Promise<string> {
  const fallback = guessTrackPath(track);
  const uploader = String(track.uploaded_by ?? track.uploadedBy ?? '');
  if (!uploader) return fallback;

  const [artistRes, songs] = await Promise.all([
    supabase.from('artists').select('id, slug').eq('profile_id', uploader).maybeSingle(),
    fetchArtistSongs(uploader),
  ]);
  const artist = artistRes.data as { id: number; slug: string | null } | null;
  if (!artist) return fallback;
  return `/artists/${artist.slug || artist.id}/${songSlug(track, songs)}`;
}
