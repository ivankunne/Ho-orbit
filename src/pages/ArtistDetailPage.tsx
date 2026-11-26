import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  Play, Heart, Share2, MapPin, Users, BadgeCheck,
  Calendar, ChevronLeft, ExternalLink, MessageSquare, Loader2, HandHeart, Settings,
  Pencil, Trash2, ChevronUp, ChevronDown, Plus,
} from 'lucide-react';
import GenreBadge from '@components/GenreBadge';
import ExpandableText from '@components/ExpandableText';
import { SOCIAL_PLATFORM_MAP } from '@data/socialPlatforms';
import { useAppState } from '@context/AppStateContext';
import { usePlayer } from '@context/PlayerContext';
import { useAuth } from '@context/AuthContext';
import { useToast } from '@components/Toast';
import { shareContent, buildShareUrl } from '@utils/share';
import { songSlug } from '@lib/trackLinks';
import { getWaveform } from '@components/Waveform';
import { formatPlays } from '@utils/format';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { supabase } from '@/lib/supabase';
import { mapProfileToArtist, countFollowers } from '@utils/artistHelpers';
import { avatarPlaceholder, coverPlaceholder } from '@utils/placeholder';
import { normalizeDonationUrl, isTikkieUrl } from '@utils/donation';
import { getOrCreateConversation } from '@services/chatService';
import { getArtistAlbums, deleteAlbum, reorderAlbums, type Album } from '@services/albumService';
import { deleteTrack, reorderAlbumTracks, mapTrack, type UploadedTrack } from '@services/uploadService';
import EditTrackModal from '@components/EditTrackModal';
import AlbumModal from '@components/AlbumModal';
import AddTracksToAlbumModal from '@components/AddTracksToAlbumModal';
import Seo from '@components/Seo';
import { breadcrumbLd, musicGroupLd, clampDescription } from '@lib/seo';
import { optimizedImage } from '@lib/image';
import EventPhaseBadge from '@components/EventPhaseBadge';
import { isEnded } from '@lib/eventStatus';

export default function ArtistDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('nummers');
  const [activeTrack, setActiveTrack] = useState(0);
  const [artist, setArtist] = useState<any>(null);
  const [artistEvents, setArtistEvents] = useState<any[]>([]);
  const [uploadedTracks, setUploadedTracks] = useState<any[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingChat, setStartingChat] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [editingTrack, setEditingTrack] = useState<UploadedTrack | null>(null);
  const [deletingTrackId, setDeletingTrackId] = useState<string | null>(null);
  const [showAlbumModal, setShowAlbumModal] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<Album | null>(null);
  const [addingTracksToAlbum, setAddingTracksToAlbum] = useState<Album | null>(null);
  const [showAllTracks, setShowAllTracks] = useState(false);

  const { followedArtists, toggleFollow, likedTracks, toggleLike } = useAppState();
  const { user } = useAuth();
  const addToast = useToast();
  const { playTrack, track: currentTrack } = usePlayer();

  useEffect(() => {
    let active = true;

    async function load() {
      let artistData: any = null;

      // Look up by slug first, fall back to numeric id for old links.
      // Use maybeSingle() so a miss returns null instead of a 406 (PostgREST
      // rejects .single() with zero rows as "Not Acceptable").
      const bySlug = await supabase.from('artists').select('*').eq('slug', slug).maybeSingle();
      if (bySlug.data) {
        artistData = bySlug.data;
      } else {
        // Try numeric id (backward compat)
        const byId = await supabase.from('artists').select('*').eq('id', slug).maybeSingle();
        if (byId.data) {
          artistData = byId.data;
        } else {
          // Fall back to profiles by username
          const { data: profileData } = await supabase.from('profiles').select('*').eq('username', slug).maybeSingle();
          if (profileData) artistData = mapProfileToArtist(profileData);
        }
      }

      // Apply deterministic placeholder fallbacks for missing artwork — the
      // list page does this via mapArtistRow, but the detail page reads raw
      // rows (to keep tracks/albums JSONB), so empty image_url/cover_url would
      // otherwise render as broken images.
      if (artistData) {
        artistData = {
          ...artistData,
          image_url: artistData.image_url || avatarPlaceholder(artistData.name || 'Artiest'),
          cover_url: artistData.cover_url || coverPlaceholder(String(artistData.id ?? artistData.name ?? 'cover')),
        };
      }

      // Artist rows aren't kept in sync with the owner's profile social links
      // (donation link, socials), so merge the linked profile's social on top.
      if (artistData?.profile_id) {
        const { data: linkedProfile } = await supabase
          .from('profiles')
          .select('social')
          .eq('id', artistData.profile_id)
          .maybeSingle();
        if (linkedProfile?.social) {
          artistData = { ...artistData, social: { ...(artistData.social || {}), ...linkedProfile.social } };
        }
      }

      if (!active) return;
      setArtist(artistData);
      setLoading(false);

      if (artistData) {
        supabase.from('events').select('*').eq('artist_id', artistData.id)
          .then(({ data: evts }) => { if (active) setArtistEvents(evts ?? []); });

        // Fetch approved tracks: prefer profile_id link, fall back to name match
        const tracksQuery = supabase.from('tracks').select('*').eq('upload_status', 'approved');
        (artistData.profile_id
          ? tracksQuery.eq('uploaded_by', artistData.profile_id)
          : tracksQuery.ilike('artist_name', artistData.name)
        ).order('created_at', { ascending: false })
          .then(({ data: uTracks }) => { if (active) setUploadedTracks(uTracks ?? []); });

        // Albums are owned by a real profile — only fetchable when linked.
        if (artistData.profile_id) {
          getArtistAlbums(artistData.profile_id).then(a => { if (active) setAlbums(a); });
        }
      }
    }

    load();
    return () => { active = false; };
  }, [slug]);

  // Live follower count from the junction table — counts follows recorded under
  // either the numeric artist id or the linked profile UUID. The follow button
  // applies an optimistic delta on top of this for instant feedback.
  useEffect(() => {
    if (!artist?.id && !artist?.profile_id) return;
    let active = true;
    countFollowers([artist?.id, artist?.profile_id]).then((c) => { if (active) setFollowerCount(c); });
    return () => { active = false; };
  }, [artist?.id, artist?.profile_id]);

  if (loading) return null;

  if (!artist) {
    return (
      <div className="flex flex-col items-center justify-center min-h-64 text-slate-400">
        <p className="text-xl font-semibold">Artiest niet gevonden</p>
        <Link to="/artists" className="text-violet-400 mt-2 hover:underline">← Terug naar artiesten</Link>
      </div>
    );
  }

  const following = followedArtists.includes(String(artist.id));
  const canMessage = !!user && !!artist.profile_id && artist.profile_id !== user.id;

  const totalPlays = [...(Array.isArray(artist.tracks) ? artist.tracks : []), ...uploadedTracks]
    .reduce((sum: number, t: any) => sum + (t.plays || 0), 0);

  async function handleMessage() {
    if (!user || !artist.profile_id) return;
    setStartingChat(true);
    const convId = await getOrCreateConversation(user.id, artist.profile_id);
    setStartingChat(false);
    if (convId) navigate(`/berichten/${convId}`);
  }

  // Build full track objects for the player from artist.tracks (JSONB array)
  const artistTracks: any[] = Array.isArray(artist.tracks) ? artist.tracks : [];
  const artistPlayerTracks = artistTracks.map(t => ({
    ...t,
    artist: artist.name,
    artistId: artist.id,
    cover_url: artist.cover_url || artist.image_url,
    genre: artist.genre,
  }));

  // Tracks come back ordered by created_at — sort_order is what the artist's
  // manual reordering actually persists to, so re-sort locally before display.
  const sortedUploadedTracks = [...uploadedTracks].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );

  // Approved user-uploaded tracks for this artist
  const uploadedPlayerTracks = sortedUploadedTracks.map(t => ({
    ...t,
    artist: t.artist_name,
    cover_url: t.cover_url || artist.image_url,
    isUploaded: true,
  }));

  const allTracks = [...artistPlayerTracks, ...uploadedPlayerTracks];

  // Song links are /artists/<slug>/<song>; the song slug is resolved against
  // the artist's public songs only, exactly like the song page does. Private
  // songs and profile-only artists (no artists row, so no slug) get no link.
  const publicSongs = uploadedTracks.filter(t => !t.is_private);
  function songPath(track: any): string | null {
    if (!artist.slug || !track.isUploaded || track.is_private) return null;
    return `/artists/${artist.slug}/${songSlug(track, publicSongs)}`;
  }

  async function shareSong(track: any) {
    const path = songPath(track);
    if (!path) return;
    const result = await shareContent({
      title: track.title,
      text: `Luister naar "${track.title}" van ${(track.artist || artist.name || '').trim()} op H-Orbit`,
      url: buildShareUrl(path),
    });
    if (result === 'copied') addToast('Link gekopieerd naar klembord', 'success');
    else if (result === 'error') addToast('Delen mislukt', 'error');
  }

  const tabs = [
    { key: 'nummers', label: 'Nummers' },
    { key: 'albums', label: 'Albums' },
    { key: 'evenementen', label: 'Evenementen' },
    { key: 'over', label: 'Over' },
  ];

  const social = artist.social ?? {};
  const donationUrl = normalizeDonationUrl(social.donation);
  const isOwner = !!user && !!artist.profile_id && artist.profile_id === user.id;
  // Master admin can manage any artist's existing tracks/albums here too, same
  // as on the owner's own /profiel page — see [[master-admin-content-control]].
  const canManageContent = isOwner || !!user?.isAdmin;
  const ownerId = artist.profile_id ?? user?.id ?? '';
  const tags: string[] = Array.isArray(artist.tags) ? artist.tags : [];

  async function handleDeleteTrack(trackId: string) {
    if (!user?.id) return;
    if (!window.confirm('Dit nummer definitief verwijderen?')) return;
    setDeletingTrackId(trackId);
    try {
      await deleteTrack(trackId, ownerId, !!user.isAdmin);
      setUploadedTracks(prev => prev.filter(t => String(t.id) !== trackId));
      addToast('Nummer verwijderd', 'success');
    } catch (e: any) {
      addToast(e?.message || 'Verwijderen mislukt', 'error');
    } finally {
      setDeletingTrackId(null);
    }
  }

  async function handleMoveTrack(trackId: string, direction: 'up' | 'down') {
    if (!user?.id) return;
    const idx = sortedUploadedTracks.findIndex(t => String(t.id) === trackId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= sortedUploadedTracks.length) return;
    const reordered = [...sortedUploadedTracks];
    [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
    setUploadedTracks(reordered.map((t, i) => ({ ...t, sort_order: i }))); // optimistic
    const ok = await reorderAlbumTracks(ownerId, reordered.map(t => String(t.id)), !!user.isAdmin);
    if (!ok) { setUploadedTracks(uploadedTracks); addToast('Volgorde wijzigen mislukt', 'error'); }
  }

  async function handleDeleteAlbum(album: Album) {
    if (!user?.id) return;
    if (!window.confirm(`Album "${album.title}" verwijderen? De nummers erin blijven bestaan als losse nummers.`)) return;
    const ok = await deleteAlbum(album.id, album.ownerId, !!user.isAdmin);
    if (!ok) { addToast('Verwijderen mislukt', 'error'); return; }
    setAlbums(prev => prev.filter(a => a.id !== album.id));
    setUploadedTracks(prev => prev.map(t => t.album_id === album.id ? { ...t, album_id: null } : t));
    addToast('Album verwijderd', 'success');
  }

  async function handleMoveAlbum(albumId: string, direction: 'up' | 'down') {
    if (!user?.id) return;
    const idx = albums.findIndex(a => a.id === albumId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || swapIdx < 0 || swapIdx >= albums.length) return;
    const reordered = [...albums];
    [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
    setAlbums(reordered); // optimistic
    const ok = await reorderAlbums(ownerId, reordered.map(a => a.id), !!user.isAdmin);
    if (!ok) { setAlbums(albums); addToast('Volgorde wijzigen mislukt', 'error'); }
  }

  function handleAlbumSaved(album: Album) {
    setAlbums(prev => prev.some(a => a.id === album.id) ? prev.map(a => a.id === album.id ? album : a) : [...prev, album]);
    setShowAlbumModal(false);
    setEditingAlbum(null);
  }

  function handleTracksAddedToAlbum(trackIds: string[]) {
    if (!addingTracksToAlbum) return;
    const albumId = addingTracksToAlbum.id;
    setUploadedTracks(prev => prev.map(t => trackIds.includes(String(t.id)) ? { ...t, album_id: albumId } : t));
    setAddingTracksToAlbum(null);
    addToast('Nummers toegevoegd aan album', 'success');
  }

  const artistPath = `/artists/${artist.slug || artist.id}`;

  return (
    <div>
      {/* Artiestenpagina's zijn openbaar en worden geïndexeerd, dus krijgen ze
          hun eigen titel, omschrijving en MusicGroup-markup in plaats van de
          generieke route-tekst. */}
      <Seo
        title={artist.name}
        description={
          artist.bio?.trim()
            ? clampDescription(artist.bio)
            : `Beluister de muziek van ${artist.name}${artist.genre ? ` (${artist.genre})` : ''} op H-orbit, het platform voor Nederlandse artiesten.`
        }
        path={artistPath}
        image={artist.image_url || undefined}
        type="profile"
        jsonLd={[
          musicGroupLd({
            name: artist.name,
            path: artistPath,
            description: artist.bio || undefined,
            image: artist.image_url || undefined,
            genres: artist.genre ? [artist.genre] : undefined,
          }),
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'Artiesten', path: '/artists' },
            { name: artist.name, path: artistPath },
          ]),
        ]}
      />
      {/* Header — one large hero image, artist name overlaid at the bottom
          (Spotify-style single-image hero, no separate circular avatar). */}
      <div className="relative h-[42vh] min-h-[320px] max-h-[480px] overflow-hidden">
        <img decoding="async"
          src={optimizedImage(artist.cover_url, 640)}
          alt=""
          fetchPriority="high"
          className="w-full h-full object-cover"
          onError={(e) => { (e.currentTarget as HTMLImageElement).src = coverPlaceholder(String(artist.id ?? artist.name)); }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#1a1528] via-[#1a1528]/55 to-black/10" />
        <Link
          to="/artists"
          className="absolute top-4 left-4 lg:left-6 flex items-center gap-1.5 bg-black/40 backdrop-blur-sm text-white text-sm px-3 py-1.5 rounded-lg hover:bg-black/60 transition-colors"
        >
          <ChevronLeft size={16} /> Artiesten
        </Link>

        <div className="absolute inset-x-0 bottom-0 px-4 lg:px-6 pb-6">
          <div className="max-w-7xl mx-auto">
            {artist.verified && (
              <div className="flex items-center gap-1.5 mb-2">
                <BadgeCheck size={16} className="text-blue-400 shrink-0" />
                <span className="text-xs sm:text-sm font-semibold text-white">Geverifieerd artiest</span>
              </div>
            )}
            <h1 className="text-4xl sm:text-5xl lg:text-7xl font-black text-white break-words drop-shadow-sm">
              {artist.name}
            </h1>
            <p className="mt-2 sm:mt-3 text-sm sm:text-base text-slate-200">
              {formatPlays(totalPlays)} maandelijkse luisteraars
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 lg:px-6">
        {/* Actiebalk — grote ronde afspeelknop, net als Spotify */}
        <div className="flex items-center gap-3 sm:gap-4 pt-6 mb-2">
          <button
            onClick={() => allTracks[0] && playTrack(allTracks[0], allTracks)}
            aria-label="Afspelen"
            className="w-14 h-14 flex items-center justify-center bg-violet-600 hover:bg-violet-500 hover:scale-105 text-white rounded-full transition-all shadow-lg shadow-violet-600/30 shrink-0"
          >
            <Play size={22} fill="white" className="ml-0.5" />
          </button>
          {!isOwner && (
            <button
              onClick={() => {
                const willFollow = !following;
                toggleFollow(artist.id);
                // Optimistic bump; the junction-table effect reconciles to the real count.
                setFollowerCount((c) => Math.max(0, c + (willFollow ? 1 : -1)));
                addToast(following ? `Je volgt ${artist.name} niet meer` : `Je volgt nu ${artist.name}`, following ? 'info' : 'success');
              }}
              className={`font-bold text-xs uppercase tracking-wider px-5 py-2.5 rounded-full transition-colors border ${
                following
                  ? 'border-violet-500 text-violet-400 hover:border-violet-400'
                  : 'border-white/25 text-slate-200 hover:border-white/50 hover:text-white'
              }`}
            >
              {following ? 'Volgend' : 'Volgen'}
            </button>
          )}
          {canMessage && (
            <button
              onClick={handleMessage}
              disabled={startingChat}
              className="flex items-center gap-2 bg-white/8 hover:bg-violet-600/20 border border-white/20 hover:border-violet-500/50 text-slate-300 hover:text-white font-medium px-4 py-2 rounded-xl transition-all disabled:opacity-50"
            >
              {startingChat
                ? <Loader2 size={16} className="animate-spin" />
                : <MessageSquare size={16} />
              }
              <span className="hidden sm:inline">Stuur bericht</span>
            </button>
          )}
          <button
            onClick={async () => {
              const result = await shareContent({
                title: artist.name,
                text: `Ontdek ${artist.name} op h-orbit`,
                url: buildShareUrl(`/artists/${artist.slug || artist.id}`),
              });
              if (result === 'copied') addToast('Link gekopieerd naar klembord!', 'success');
              else if (result === 'shared') addToast('Gedeeld!', 'success');
            }}
            aria-label="Delen"
            className="p-2 rounded-full text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
          >
            <Share2 size={18} />
          </button>
        </div>

        {/* Secundaire info — genre, locatie, volgers */}
        <div className="flex items-center gap-3 text-sm text-slate-400 flex-wrap mb-6">
          <GenreBadge genre={artist.genre} size="md" />
          <span className="flex items-center gap-1"><MapPin size={12} />{artist.location}</span>
          <span className="flex items-center gap-1"><Users size={12} />{formatPlays(followerCount)} volgers</span>
        </div>

        {/* Sociale links */}
        {Object.entries(social).some(([k, v]) => k !== 'donation' && Boolean(v)) && (
          <div className="flex gap-2 mb-6 flex-wrap">
            {Object.entries(social).map(([key, value]) => {
              if (!value) return null;
              const cfg = SOCIAL_PLATFORM_MAP[key];
              if (!cfg) return null;
              return (
                <a
                  key={key}
                  href={cfg.buildUrl(value)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg transition-colors"
                >
                  <cfg.icon className={`w-3.5 h-3.5 ${cfg.color}`} />
                  {cfg.label}
                  <ExternalLink size={10} className="text-slate-600" />
                </a>
              );
            })}
          </div>
        )}

        {/* Donatie / Tikkie — "Steun mij" */}
        {donationUrl && (
          <a
            href={donationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 mb-6 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors shadow-lg shadow-violet-600/20"
          >
            <HandHeart size={16} />
            {isTikkieUrl(donationUrl) ? `Steun ${artist.name} via Tikkie` : `Steun ${artist.name}`}
            <ExternalLink size={12} className="text-white/70" />
          </a>
        )}

        {/* Owner reminder — only the artist sees this, only when no link is set */}
        {isOwner && !donationUrl && (
          <Link
            to="/account"
            className="flex items-start gap-3 mb-6 p-3.5 rounded-xl border border-violet-500/30 bg-violet-600/10 hover:bg-violet-600/15 transition-colors"
          >
            <HandHeart size={18} className="text-violet-300 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-violet-100">Voeg een donatielink toe</p>
              <p className="text-xs text-slate-400 mt-0.5">
                Heb je een Tikkie of betaalverzoek? Voeg het toe in je account, dan kunnen fans je hier direct steunen.
              </p>
            </div>
            <Settings size={15} className="text-slate-500 shrink-0 mt-0.5 ml-auto" />
          </Link>
        )}

        {/* Tags */}
        {tags.length > 0 && (
          <div className="flex gap-2 mb-8 flex-wrap">
            {tags.map(tag => (
              <span key={tag} className="text-xs bg-white/8 text-slate-300 px-3 py-1 rounded-full border border-white/10">
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Tabs */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="mb-8">
          <TabsList className="border-b border-white/10 gap-0 rounded-none bg-transparent p-0 w-full h-auto justify-start overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
            {tabs.map(tab => (
              <TabsTrigger
                key={tab.key}
                value={tab.key}
                className="shrink-0 whitespace-nowrap rounded-none border-b-2 border-transparent px-4 py-2.5 text-sm font-medium transition-colors data-[state=active]:border-violet-500 data-[state=active]:text-violet-400 data-[state=active]:bg-transparent data-[state=active]:shadow-none text-slate-400 hover:text-white"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* Tab: Nummers */}
          <TabsContent value="nummers">
            <h2 className="text-xl sm:text-2xl font-bold text-white mb-4">Populair</h2>
            <div className="space-y-1 mb-6">
              {allTracks.length === 0 && (
                <p className="text-slate-500 text-sm py-8 text-center">Geen nummers gevonden.</p>
              )}
              {(showAllTracks ? allTracks : allTracks.slice(0, 5)).map((track, i) => {
                const isActive = currentTrack?.id === track.id;
                const liked = likedTracks.includes(track.id);
                const uploadedIdx = track.isUploaded
                  ? sortedUploadedTracks.findIndex(t => String(t.id) === String(track.id))
                  : -1;
                return (
                  <div
                    key={track.id}
                    onClick={() => { setActiveTrack(i); playTrack(track, allTracks); }}
                    className={`flex items-center gap-2 sm:gap-4 p-3 rounded-xl group cursor-pointer transition-colors ${
                      isActive ? 'bg-violet-600/10 border border-violet-500/20' : 'hover:bg-white/4'
                    }`}
                  >
                    {isActive
                      ? <Play size={14} className="text-violet-400 w-5 shrink-0" fill="currentColor" />
                      : <span className="w-5 text-center text-sm text-slate-500 shrink-0 group-hover:hidden">{i + 1}</span>
                    }
                    <img decoding="async" loading="lazy"
                      src={optimizedImage(track.cover_url || coverPlaceholder(track.title), 40)}
                      alt=""
                      className="w-10 h-10 rounded-md object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className={`text-sm font-medium truncate min-w-0 ${isActive ? 'text-violet-400' : 'text-white'}`}>{track.title}</p>
                        {track.isUploaded && (
                          <span className="text-[10px] bg-violet-500/20 text-violet-400 border border-violet-500/25 px-1.5 py-0.5 rounded shrink-0">Upload</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 truncate">{albums.find(a => a.id === track.album_id)?.title ?? track.genre}</p>
                    </div>
                    <span className="text-xs text-slate-500 hidden sm:block shrink-0">{formatPlays(track.plays ?? 0)} streams</span>
                    <span className="text-xs text-slate-500 shrink-0">{track.duration}</span>
                    <button
                      onClick={e => { e.stopPropagation(); toggleLike(track.id); }}
                      className={`p-1 sm:p-1.5 transition-all shrink-0 ${liked ? 'text-violet-400' : 'text-slate-600 hover:text-slate-300'}`}
                    >
                      <Heart size={14} fill={liked ? 'currentColor' : 'none'} />
                    </button>
                    {songPath(track) && (
                      <button
                        onClick={e => { e.stopPropagation(); shareSong(track); }}
                        title="Delen"
                        aria-label={`${track.title} delen`}
                        className="p-1 sm:p-1.5 text-slate-600 hover:text-slate-300 transition-colors shrink-0"
                      >
                        <Share2 size={14} />
                      </button>
                    )}
                    {canManageContent && track.isUploaded && (
                      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                        <button
                          onClick={() => handleMoveTrack(String(track.id), 'up')}
                          disabled={uploadedIdx <= 0}
                          title="Omhoog verplaatsen"
                          className="p-1 sm:p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none"
                        >
                          <ChevronUp size={13} />
                        </button>
                        <button
                          onClick={() => handleMoveTrack(String(track.id), 'down')}
                          disabled={uploadedIdx === -1 || uploadedIdx === sortedUploadedTracks.length - 1}
                          title="Omlaag verplaatsen"
                          className="p-1 sm:p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none"
                        >
                          <ChevronDown size={13} />
                        </button>
                        <button
                          onClick={() => setEditingTrack(mapTrack(track))}
                          title="Bewerken"
                          className="p-1 sm:p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => handleDeleteTrack(String(track.id))}
                          disabled={deletingTrackId === String(track.id)}
                          title="Verwijderen"
                          className="p-1 sm:p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors disabled:opacity-50"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {allTracks.length > 5 && (
              <button
                onClick={() => setShowAllTracks(v => !v)}
                className="text-sm font-semibold text-slate-400 hover:text-white transition-colors mb-6"
              >
                {showAllTracks ? 'Minder weergeven' : 'Meer weergeven'}
              </button>
            )}

            {/* Waveform visualizer */}
            {artistTracks.length > 0 && (
              <div className="bg-white/3 border border-white/8 rounded-2xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold text-white">{artistTracks[activeTrack]?.title}</p>
                    <p className="text-xs text-slate-500">{artistTracks[activeTrack]?.album} · {artistTracks[activeTrack]?.duration}</p>
                  </div>
                  <button
                    onClick={() => allTracks[activeTrack] && playTrack(allTracks[activeTrack], allTracks)}
                    className="w-9 h-9 bg-violet-600 rounded-full flex items-center justify-center hover:bg-violet-500 transition-colors"
                  >
                    <Play size={14} className="text-white ml-0.5" fill="white" />
                  </button>
                </div>

                {/* Waveform bars */}
                <div className="flex items-end gap-[2px] h-16 cursor-pointer">
                  {getWaveform(activeTrack + 1).map((h, i) => {
                    const played = i < 30;
                    return (
                      <div
                        key={i}
                        className={`flex-1 rounded-sm transition-all hover:opacity-80 ${
                          played ? 'bg-violet-500' : 'bg-white/15'
                        }`}
                        style={{ height: `${h}%` }}
                      />
                    );
                  })}
                </div>
                <div className="flex justify-between text-[10px] text-slate-600 mt-1.5">
                  <span>1:45</span>
                  <span>{artistTracks[activeTrack]?.duration}</span>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Tab: Albums */}
          <TabsContent value="albums">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl sm:text-2xl font-bold text-white">Discografie</h2>
              {isOwner && (
                <button
                  onClick={() => { setEditingAlbum(null); setShowAlbumModal(true); }}
                  className="flex items-center gap-1.5 bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/30 text-violet-400 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
                >
                  <Plus size={13} /> Album toevoegen
                </button>
              )}
            </div>
            {albums.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-10">Nog geen albums.</p>
            ) : (
              <div
                className="flex gap-4 overflow-x-auto snap-x snap-mandatory pb-2 -mx-4 px-4 lg:-mx-6 lg:px-6"
                style={{ scrollbarWidth: 'none' }}
              >
                {albums.map((album, albumIdx) => {
                  const trackCount = uploadedTracks.filter(t => t.album_id === album.id).length;
                  return (
                    <div
                      key={album.id}
                      className="group bg-white/3 hover:bg-white/6 border border-white/5 rounded-xl overflow-hidden transition-all shrink-0 w-36 sm:w-44 snap-start"
                    >
                      <Link to={`/albums/${album.id}`} className="block cursor-pointer">
                        <div className="relative aspect-square overflow-hidden">
                          <img decoding="async" loading="lazy"
                            src={optimizedImage(album.coverUrl || coverPlaceholder(album.title), 200)}
                            alt={album.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <div className="w-12 h-12 bg-violet-600 rounded-full flex items-center justify-center">
                              <Play size={20} className="text-white ml-0.5" fill="white" />
                            </div>
                          </div>
                        </div>
                        <div className="p-3 pb-0">
                          <p className="text-sm font-semibold text-white truncate">{album.title}</p>
                          <p className="text-xs text-slate-400">
                            {album.releaseDate ? `${new Date(`${album.releaseDate}T00:00:00`).getFullYear()} · ` : ''}
                            {trackCount} {trackCount === 1 ? 'nummer' : 'nummers'}
                          </p>
                        </div>
                      </Link>
                      {canManageContent && (
                        <div className="flex items-center gap-1 p-3 pt-2 -ml-1">
                          <button onClick={() => handleMoveAlbum(album.id, 'up')} disabled={albumIdx === 0} title="Album omhoog"
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none">
                            <ChevronUp size={13} />
                          </button>
                          <button onClick={() => handleMoveAlbum(album.id, 'down')} disabled={albumIdx === albums.length - 1} title="Album omlaag"
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none">
                            <ChevronDown size={13} />
                          </button>
                          <button onClick={() => setAddingTracksToAlbum(album)} title="Nummers toevoegen"
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors">
                            <Plus size={14} />
                          </button>
                          <button onClick={() => { setEditingAlbum(album); setShowAlbumModal(true); }} title="Album bewerken"
                            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/8 rounded-lg transition-colors">
                            <Pencil size={13} />
                          </button>
                          <button onClick={() => handleDeleteAlbum(album)} title="Album verwijderen"
                            className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors">
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* Tab: Evenementen */}
          <TabsContent value="evenementen" className="space-y-4">
            {artistEvents.length === 0 ? (
              <p className="text-slate-400 text-center py-8">Geen aankomende evenementen</p>
            ) : (
              // Eerst wat nog komt (eerstvolgende bovenaan), daarna wat al
              // geweest is (meest recente eerst), met een label.
              [...artistEvents]
                .sort((a, b) => {
                  const ea = isEnded(a.date), eb = isEnded(b.date);
                  if (ea !== eb) return ea ? 1 : -1;
                  return ea ? (a.date < b.date ? 1 : -1) : (a.date < b.date ? -1 : 1);
                })
                .map(event => (
                <Link
                  key={event.id}
                  to={`/events/${event.id}`}
                  className={`flex flex-col sm:flex-row gap-4 p-4 border rounded-xl transition-colors ${isEnded(event.date) ? 'bg-white/[0.02] hover:bg-white/[0.04] border-white/5' : 'bg-white/3 hover:bg-white/6 border-white/5'}`}
                >
                  <img decoding="async" loading="lazy" src={optimizedImage(event.poster_url, 112)} alt={event.name} className={`w-full sm:w-20 sm:h-28 object-cover rounded-lg ${isEnded(event.date) ? 'opacity-50 grayscale' : ''}`} />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Calendar size={14} className="text-violet-400" />
                      <span className="text-sm text-violet-400 font-medium">{event.date} · {event.time}</span>
                      <EventPhaseBadge date={event.date} />
                    </div>
                    <h3 className="font-semibold text-white mb-1">{event.name}</h3>
                    <p className="text-sm text-slate-400">{event.venue}, {event.city}</p>
                    <p className="text-sm text-slate-500 mt-1">{event.price}</p>
                  </div>
                  <div className="sm:self-center">
                    <span className={`text-xs font-medium px-3 py-1.5 rounded-lg ${isEnded(event.date) ? 'bg-white/6 text-slate-400' : 'bg-violet-600/20 text-violet-400'}`}>
                      {isEnded(event.date) ? 'Bekijken' : 'Tickets'}
                    </span>
                  </div>
                </Link>
              ))
            )}
          </TabsContent>

          {/* Tab: Over */}
          <TabsContent value="over" className="max-w-2xl">
            <div className="relative rounded-2xl overflow-hidden min-h-[280px] border border-white/5">
              <img decoding="async" loading="lazy"
                src={optimizedImage(artist.cover_url, 400)}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover opacity-25 scale-110 blur-[2px]"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-[#1a1528]/80 to-[#1a1528]" />
              <div className="relative p-6 sm:p-8">
                <p className="text-3xl sm:text-4xl font-black text-white">{formatPlays(totalPlays)}</p>
                <p className="text-sm text-slate-400 mb-5">maandelijkse luisteraars</p>
                {artist.bio ? (
                  <ExpandableText text={artist.bio} className="text-slate-200 leading-relaxed whitespace-pre-line" />
                ) : (
                  <p className="text-slate-200 leading-relaxed whitespace-pre-line">Deze artiest heeft nog geen bio toegevoegd.</p>
                )}
                {artist.location && (
                  <p className="flex items-center gap-1.5 text-sm text-slate-400 mt-5">
                    <MapPin size={14} />{artist.location}
                  </p>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>

        <div className="pb-16" />
      </div>

      {editingTrack && user?.id && (
        <EditTrackModal
          track={editingTrack}
          userId={editingTrack.uploadedBy || ownerId}
          albums={albums}
          isAdmin={!!user.isAdmin}
          onClose={() => setEditingTrack(null)}
          onSaved={updated => {
            setUploadedTracks(prev => prev.map(t => String(t.id) === updated.id ? {
              ...t,
              title: updated.title,
              genre: updated.genre,
              description: updated.description,
              tags: updated.tags,
              explicit: updated.explicit,
              is_private: updated.isPrivate,
              isrc: updated.isrc,
              upc: updated.upc,
              album_id: updated.albumId,
              sort_order: updated.sortOrder,
              cover_url: updated.cover,
            } : t));
            setEditingTrack(null);
            addToast('Nummer bijgewerkt', 'success');
          }}
        />
      )}

      {showAlbumModal && user?.id && (
        <AlbumModal
          album={editingAlbum}
          userId={editingAlbum?.ownerId ?? ownerId}
          isAdmin={!!user.isAdmin}
          onClose={() => { setShowAlbumModal(false); setEditingAlbum(null); }}
          onSaved={handleAlbumSaved}
        />
      )}

      {addingTracksToAlbum && user?.id && (
        <AddTracksToAlbumModal
          album={addingTracksToAlbum}
          tracks={uploadedTracks.filter(t => !t.album_id).map(mapTrack)}
          existingTrackCount={uploadedTracks.filter(t => t.album_id === addingTracksToAlbum.id).length}
          userId={ownerId}
          isAdmin={!!user.isAdmin}
          onClose={() => setAddingTracksToAlbum(null)}
          onAdded={handleTracksAddedToAlbum}
        />
      )}
    </div>
  );
}
