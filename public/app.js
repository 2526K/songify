const audio = document.getElementById('audio-el');

const isLocalHost = ['localhost', '127.0.0.1'].includes(location.hostname) || location.hostname.endsWith('.local');

const state = {
  tab: 'home',
  homeTracks: JSON.parse(localStorage.getItem('bitchord_home_cache') || '[]'),
  searchTracks: [],
  liked: JSON.parse(localStorage.getItem('bitchord_liked') || '[]'),
  playlists: JSON.parse(localStorage.getItem('bitchord_playlists') || '[]'),
  activePlaylistId: null, // null | 'liked' | custom playlist id
  pendingTrackForPlaylist: null,
  queue: [],
  currentIndex: -1,
  shuffle: false,
  repeat: 'off', // 'off' | 'all' | 'one'
  lyrics: [], // [{ time, text }]
  plainLyrics: null,
  activeLyricIdx: -1,
  isSeeking: false,
  useIframeFallback: !isLocalHost || localStorage.getItem('bitchord_use_iframe') === '1',
  ytReady: false,
  pendingYtTrackId: null
};

let ytPlayer = null;
let ytPollTimer = null;

function initYtPlayer() {
  if (ytPlayer || !window.YT?.Player) return;
  ytPlayer = new window.YT.Player('yt-fallback-host', {
    height: '135',
    width: '240',
    playerVars: {
      playsinline: 1,
      controls: 0,
      disablekb: 1,
      rel: 0,
      origin: window.location.origin
    },
    events: {
      onReady: () => {
        state.ytReady = true;
        if (state.pendingYtTrackId) {
          const id = state.pendingYtTrackId;
          state.pendingYtTrackId = null;
          ytPlayer.loadVideoById(id);
          const track = currentTrack();
          if (track) els.miniArtist.textContent = 'Tap ▶ if paused';
        }
      },
      onError: (e) => {
        if (!state.useIframeFallback) return;
        stopYtPoll();
        els.miniArtist.textContent = `Unavailable (${e.data}) — try next`;
        els.playerArtist.textContent = `Unavailable (${e.data})`;
      },
      onStateChange: (e) => {
        const YTState = window.YT?.PlayerState;
        if (!YTState || !state.useIframeFallback) return;
        if (e.data === YTState.PLAYING) {
          els.miniPlayIcon.innerHTML = PAUSE_SVG;
          els.playIcon.innerHTML = PAUSE_SVG;
          els.playerArt.classList.remove('paused');
          const track = currentTrack();
          if (track) els.playerArtist.textContent = track.artist;
          if (track) els.miniArtist.textContent = track.artist;
          startYtPoll();
        } else if (e.data === YTState.PAUSED) {
          els.miniPlayIcon.innerHTML = PLAY_SVG;
          els.playIcon.innerHTML = PLAY_SVG;
          els.playerArt.classList.add('paused');
          stopYtPoll();
        } else if (e.data === YTState.CUED) {
          els.miniArtist.textContent = 'Tap ▶ to play';
        } else if (e.data === YTState.ENDED) {
          stopYtPoll();
          playNext();
        }
      }
    }
  });
}

window.onYouTubeIframeAPIReady = initYtPlayer;
if (window.YT?.Player) {
  initYtPlayer();
} else {
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
}

function startYtPoll() {
  stopYtPoll();
  ytPollTimer = setInterval(() => {
    if (!state.useIframeFallback || !ytPlayer || typeof ytPlayer.getCurrentTime !== 'function') return;
    const cur = ytPlayer.getCurrentTime() || 0;
    const dur = ytPlayer.getDuration() || 0;
    if (dur > 0) {
      const pct = (cur / dur) * 100;
      els.miniProgressFill.style.width = `${pct}%`;
      if (!state.isSeeking) {
        els.seekSlider.value = String(pct);
        els.timeCurrent.textContent = formatTime(cur);
      }
      els.timeTotal.textContent = formatTime(dur);
    }
    syncLyrics(cur);
  }, 250);
}

function stopYtPoll() {
  if (ytPollTimer) {
    clearInterval(ytPollTimer);
    ytPollTimer = null;
  }
}

const els = {
  ambientBg: document.getElementById('ambient-bg'),
  playerAmbient: document.getElementById('player-ambient'),
  viewTitle: document.getElementById('view-title'),
  searchBarWrap: document.getElementById('search-bar-wrap'),
  searchInput: document.getElementById('search-input'),
  clearSearchBtn: document.getElementById('clear-search-btn'),
  homeList: document.getElementById('home-list'),
  searchList: document.getElementById('search-list'),
  searchStatus: document.getElementById('search-status'),
  libraryList: document.getElementById('library-list'),
  libraryCount: document.getElementById('library-count'),
  libraryHome: document.getElementById('library-home'),
  playlistsGrid: document.getElementById('playlists-grid'),
  playlistDetail: document.getElementById('playlist-detail'),
  playlistDetailTitle: document.getElementById('playlist-detail-title'),
  newPlaylistBtn: document.getElementById('new-playlist-btn'),
  backToLibraryBtn: document.getElementById('back-to-library-btn'),
  playPlaylistBtn: document.getElementById('play-playlist-btn'),
  createPlaylistModal: document.getElementById('create-playlist-modal'),
  newPlaylistName: document.getElementById('new-playlist-name'),
  cancelCreatePlaylist: document.getElementById('cancel-create-playlist'),
  confirmCreatePlaylist: document.getElementById('confirm-create-playlist'),
  addPlaylistModal: document.getElementById('add-playlist-modal'),
  addPlaylistTrackName: document.getElementById('add-playlist-track-name'),
  addPlaylistOptions: document.getElementById('add-playlist-options'),
  addModalNewPlaylist: document.getElementById('add-modal-new-playlist'),
  closeAddPlaylist: document.getElementById('close-add-playlist'),
  addToPlaylistBtn: document.getElementById('add-to-playlist-btn'),
  miniPlayer: document.getElementById('mini-player'),
  miniArt: document.getElementById('mini-art'),
  miniTitle: document.getElementById('mini-title'),
  miniArtist: document.getElementById('mini-artist'),
  miniPlayBtn: document.getElementById('mini-play-btn'),
  miniPlayIcon: document.getElementById('mini-play-icon'),
  miniNextBtn: document.getElementById('mini-next-btn'),
  miniProgressFill: document.getElementById('mini-progress-fill'),
  playerSheet: document.getElementById('player-sheet'),
  closeSheetBtn: document.getElementById('close-sheet-btn'),
  playerArt: document.getElementById('player-art'),
  playerTitle: document.getElementById('player-title'),
  playerArtist: document.getElementById('player-artist'),
  likeBtn: document.getElementById('like-btn'),
  seekSlider: document.getElementById('seek-slider'),
  timeCurrent: document.getElementById('time-current'),
  timeTotal: document.getElementById('time-total'),
  playBtn: document.getElementById('play-btn'),
  playIcon: document.getElementById('play-icon'),
  prevBtn: document.getElementById('prev-btn'),
  nextBtn: document.getElementById('next-btn'),
  shuffleBtn: document.getElementById('shuffle-btn'),
  repeatBtn: document.getElementById('repeat-btn'),
  lyricsContainer: document.getElementById('lyrics-container'),
  queueList: document.getElementById('queue-list'),
  installHintBtn: document.getElementById('install-hint-btn'),
  installModal: document.getElementById('install-modal'),
  closeInstallModal: document.getElementById('close-install-modal'),
  refreshHomeBtn: document.getElementById('refresh-home-btn')
};

const PLAY_SVG = '<path d="M8 5v14l11-7z"/>';
const PAUSE_SVG = '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function currentTrack() {
  return state.queue[state.currentIndex] || null;
}

function isLiked(id) {
  return state.liked.some((t) => t.id === id);
}

function toggleLike(track) {
  if (!track) return;
  if (isLiked(track.id)) {
    state.liked = state.liked.filter((t) => t.id !== track.id);
  } else {
    state.liked = [track, ...state.liked];
  }
  localStorage.setItem('bitchord_liked', JSON.stringify(state.liked));
  updateLikeUI();
  renderLibrary();
}

function updateLikeUI() {
  const track = currentTrack();
  els.likeBtn.classList.toggle('liked', Boolean(track && isLiked(track.id)));
}

function savePlaylists() {
  localStorage.setItem('bitchord_playlists', JSON.stringify(state.playlists));
}

function getPlaylistTracks(playlistId) {
  if (playlistId === 'liked') return state.liked;
  const pl = state.playlists.find((p) => p.id === playlistId);
  return pl ? pl.tracks : [];
}

function openCreatePlaylistModal() {
  els.newPlaylistName.value = '';
  els.createPlaylistModal.classList.remove('hidden');
  setTimeout(() => els.newPlaylistName.focus(), 50);
}

function closeCreatePlaylistModal() {
  els.createPlaylistModal.classList.add('hidden');
}

function createPlaylist(name) {
  const trimmed = name.trim();
  if (!trimmed) return;
  const playlist = {
    id: `pl_${Date.now()}`,
    name: trimmed,
    tracks: []
  };
  if (state.pendingTrackForPlaylist) {
    playlist.tracks.push(state.pendingTrackForPlaylist);
  }
  state.playlists = [playlist, ...state.playlists];
  savePlaylists();
  closeCreatePlaylistModal();
  renderLibrary();
  if (!els.addPlaylistModal.classList.contains('hidden')) {
    renderAddPlaylistOptions();
  }
}

function openAddToPlaylistModal(track) {
  if (!track) return;
  state.pendingTrackForPlaylist = track;
  els.addPlaylistTrackName.textContent = `${track.title} — ${track.artist}`;
  renderAddPlaylistOptions();
  els.addPlaylistModal.classList.remove('hidden');
}

function renderAddPlaylistOptions() {
  const track = state.pendingTrackForPlaylist;
  if (!track) return;
  els.addPlaylistOptions.innerHTML = '';

  // Mandatory Liked Songs option
  const likedBtn = document.createElement('button');
  const likedHas = isLiked(track.id);
  likedBtn.className = `playlist-option-btn${likedHas ? ' added' : ''}`;
  likedBtn.innerHTML = `<span>♥ Liked Songs</span><span>${likedHas ? '✓' : '+'}</span>`;
  likedBtn.addEventListener('click', () => {
    toggleLike(track);
    renderAddPlaylistOptions();
  });
  els.addPlaylistOptions.appendChild(likedBtn);

  // Custom playlists
  for (const pl of state.playlists) {
    const has = pl.tracks.some((t) => t.id === track.id);
    const btn = document.createElement('button');
    btn.className = `playlist-option-btn${has ? ' added' : ''}`;
    const nameSpan = document.createElement('span');
    nameSpan.textContent = pl.name;
    const statusSpan = document.createElement('span');
    statusSpan.textContent = has ? '✓' : '+';
    btn.append(nameSpan, statusSpan);
    btn.addEventListener('click', () => {
      if (has) {
        pl.tracks = pl.tracks.filter((t) => t.id !== track.id);
      } else {
        pl.tracks = [track, ...pl.tracks];
      }
      savePlaylists();
      renderAddPlaylistOptions();
      renderLibrary();
    });
    els.addPlaylistOptions.appendChild(btn);
  }
}

function createTrackCard(track, idx, list, options = {}) {
  const card = document.createElement('div');
  card.className = 'track-card';
  const active = currentTrack();
  if (active && active.id === track.id) {
    card.classList.add('playing');
  }

  const img = document.createElement('img');
  img.className = 'track-thumb';
  img.src = track.thumbnail || '/icon.svg';
  img.alt = '';
  img.loading = 'lazy';

  const info = document.createElement('div');
  info.className = 'track-info';

  const title = document.createElement('div');
  title.className = 'track-title';
  title.textContent = track.title;

  const artist = document.createElement('div');
  artist.className = 'track-artist';
  artist.textContent = track.artist;

  info.append(title, artist);

  const dur = document.createElement('span');
  dur.className = 'track-dur';
  dur.textContent = track.durationText || (track.duration ? formatTime(track.duration) : '');

  const actionBtn = document.createElement('button');
  actionBtn.className = 'track-action-btn';
  if (options.onRemove) {
    actionBtn.textContent = '−';
    actionBtn.title = 'Remove from playlist';
    actionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onRemove(track);
    });
  } else {
    actionBtn.textContent = '+';
    actionBtn.title = 'Add to playlist';
    actionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openAddToPlaylistModal(track);
    });
  }

  card.append(img, info, dur, actionBtn);
  card.addEventListener('click', () => playFromList(list, idx));
  return card;
}

function renderTrackList(container, tracks, options = {}) {
  container.innerHTML = '';
  tracks.forEach((t, i) => container.appendChild(createTrackCard(t, i, tracks, options)));
}

function renderLibrary() {
  if (state.activePlaylistId) {
    els.libraryHome.classList.add('hidden');
    els.playlistDetail.classList.remove('hidden');

    const isLikedPl = state.activePlaylistId === 'liked';
    const pl = isLikedPl
      ? { id: 'liked', name: 'Liked Songs', tracks: state.liked }
      : state.playlists.find((p) => p.id === state.activePlaylistId);

    if (!pl) {
      state.activePlaylistId = null;
      renderLibrary();
      return;
    }

    els.playlistDetailTitle.textContent = pl.name;
    els.libraryCount.textContent = `${pl.tracks.length} songs`;
    if (pl.tracks.length === 0) {
      els.libraryList.innerHTML = `<div class="empty-state">${
        isLikedPl ? 'Tap the heart on any song to save it here.' : 'Tap + on any song to add it to this playlist.'
      }</div>`;
      return;
    }
    renderTrackList(els.libraryList, pl.tracks, {
      onRemove: (track) => {
        if (isLikedPl) {
          toggleLike(track);
        } else {
          pl.tracks = pl.tracks.filter((t) => t.id !== track.id);
          savePlaylists();
          renderLibrary();
        }
      }
    });
    return;
  }

  els.libraryHome.classList.remove('hidden');
  els.playlistDetail.classList.add('hidden');
  els.playlistsGrid.innerHTML = '';

  // Mandatory Liked Songs playlist
  const likedRow = document.createElement('div');
  likedRow.className = 'track-card';
  likedRow.innerHTML = `
    <div class="playlist-icon-box">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
    </div>
    <div class="track-info">
      <div class="track-title">Liked Songs</div>
      <div class="track-artist">${state.liked.length} songs • Mandatory</div>
    </div>
  `;
  likedRow.addEventListener('click', () => {
    state.activePlaylistId = 'liked';
    renderLibrary();
  });
  els.playlistsGrid.appendChild(likedRow);

  // Custom playlists
  for (const pl of state.playlists) {
    const row = document.createElement('div');
    row.className = 'track-card';

    const icon = document.createElement('div');
    icon.className = 'playlist-icon-box custom';
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/></svg>';

    const info = document.createElement('div');
    info.className = 'track-info';
    const title = document.createElement('div');
    title.className = 'track-title';
    title.textContent = pl.name;
    const sub = document.createElement('div');
    sub.className = 'track-artist';
    sub.textContent = `${pl.tracks.length} songs`;
    info.append(title, sub);

    const delBtn = document.createElement('button');
    delBtn.className = 'track-action-btn';
    delBtn.textContent = '✕';
    delBtn.title = 'Delete playlist';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.playlists = state.playlists.filter((p) => p.id !== pl.id);
      savePlaylists();
      renderLibrary();
    });

    row.append(icon, info, delBtn);
    row.addEventListener('click', () => {
      state.activePlaylistId = pl.id;
      renderLibrary();
    });
    els.playlistsGrid.appendChild(row);
  }
}

function renderQueue() {
  els.queueList.innerHTML = '';
  state.queue.forEach((t, i) => {
    const card = createTrackCard(t, i, state.queue);
    els.queueList.appendChild(card);
  });
}

function refreshActiveTrackHighlights() {
  if (state.homeTracks.length) renderTrackList(els.homeList, state.homeTracks);
  if (state.searchTracks.length) renderTrackList(els.searchList, state.searchTracks);
  renderLibrary();
  renderQueue();
}

function playFromList(list, index) {
  state.queue = [...list];
  state.currentIndex = index;
  playCurrentTrack();
}

async function playCurrentTrack() {
  const track = currentTrack();
  if (!track) return;

  els.miniPlayer.classList.remove('hidden');
  const art = track.thumbnail || '/icon.svg';

  els.miniArt.src = art;
  els.miniTitle.textContent = track.title;
  els.miniArtist.textContent = track.artist;
  els.playerArt.src = art;
  els.playerTitle.textContent = track.title;
  els.playerArtist.textContent = track.artist;

  const bgUrl = `url("${art}")`;
  els.ambientBg.style.backgroundImage = bgUrl;
  els.playerAmbient.style.backgroundImage = bgUrl;

  updateLikeUI();
  refreshActiveTrackHighlights();
  updateMediaSession(track);

  if (state.useIframeFallback) {
    audio.pause();
    audio.removeAttribute('src');
    if (state.ytReady && ytPlayer) {
      ytPlayer.loadVideoById(track.id);
    } else {
      state.pendingYtTrackId = track.id;
      els.miniArtist.textContent = 'Starting player...';
    }
    loadLyrics(track);
    return;
  }

  const supportsHLS = Boolean(audio.canPlayType('application/vnd.apple.mpegurl'));
  audio.src = supportsHLS
    ? `/api/hls.m3u8?id=${encodeURIComponent(track.id)}`
    : `/api/stream?id=${encodeURIComponent(track.id)}`;
  try {
    await audio.play();
  } catch (err) {
    if (state.useIframeFallback) return;
    console.warn('Playback blocked or interrupted:', err);
    els.miniArtist.textContent = `Tap Play (${err.name || 'blocked'})`;
    els.playerArtist.textContent = `${track.artist} • Tap Play`;
  }

  loadLyrics(track);
}

function updateMediaSession(track) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: track.album || 'BitChord',
    artwork: track.thumbnail ? [{ src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' }] : []
  });

  navigator.mediaSession.setActionHandler('play', () => audio.play());
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  navigator.mediaSession.setActionHandler('previoustrack', playPrev);
  navigator.mediaSession.setActionHandler('nexttrack', playNext);
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (Number.isFinite(details.seekTime)) {
      audio.currentTime = details.seekTime;
    }
  });
}

function playNext() {
  if (state.queue.length === 0) return;
  if (state.repeat === 'one') {
    audio.currentTime = 0;
    audio.play();
    return;
  }
  if (state.shuffle && state.queue.length > 1) {
    let nextIdx = state.currentIndex;
    while (nextIdx === state.currentIndex) {
      nextIdx = Math.floor(Math.random() * state.queue.length);
    }
    state.currentIndex = nextIdx;
    playCurrentTrack();
    return;
  }
  if (state.currentIndex < state.queue.length - 1) {
    state.currentIndex += 1;
    playCurrentTrack();
  } else if (state.repeat === 'all') {
    state.currentIndex = 0;
    playCurrentTrack();
  }
}

function playPrev() {
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (state.currentIndex > 0) {
    state.currentIndex -= 1;
    playCurrentTrack();
  }
}

function parseLRC(lrcText) {
  const lines = [];
  const regex = /^\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)$/;
  for (const raw of lrcText.split('\n')) {
    const match = raw.trim().match(regex);
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const ms = match[3] ? Number(match[3].padEnd(3, '0')) : 0;
    const text = match[4].trim();
    if (text) {
      lines.push({ time: min * 60 + sec + ms / 1000, text });
    }
  }
  return lines;
}

async function loadLyrics(track) {
  state.lyrics = [];
  state.plainLyrics = null;
  state.activeLyricIdx = -1;
  els.lyricsContainer.innerHTML = '<div class="lyrics-placeholder">Loading lyrics...</div>';

  try {
    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      duration: String(track.duration || 0)
    });
    const res = await fetch(`/api/lyrics?${params.toString()}`);
    const data = await res.json();

    if (currentTrack()?.id !== track.id) return;

    if (data.syncedLyrics) {
      state.lyrics = parseLRC(data.syncedLyrics);
      renderLyrics();
    } else if (data.plainLyrics) {
      state.plainLyrics = data.plainLyrics;
      renderLyrics();
    } else {
      els.lyricsContainer.innerHTML = '<div class="lyrics-placeholder">No lyrics found for this track.</div>';
    }
  } catch {
    els.lyricsContainer.innerHTML = '<div class="lyrics-placeholder">Could not load lyrics.</div>';
  }
}

function renderLyrics() {
  els.lyricsContainer.innerHTML = '';
  if (state.lyrics.length > 0) {
    state.lyrics.forEach((line, idx) => {
      const div = document.createElement('div');
      div.className = 'lyric-line';
      div.dataset.idx = String(idx);
      div.textContent = line.text;
      div.addEventListener('click', () => {
        audio.currentTime = line.time;
        if (audio.paused) audio.play().catch(() => {});
      });
      els.lyricsContainer.appendChild(div);
    });
    return;
  }
  if (state.plainLyrics) {
    for (const line of state.plainLyrics.split('\n')) {
      const div = document.createElement('div');
      div.className = 'lyric-line active';
      div.textContent = line || ' ';
      els.lyricsContainer.appendChild(div);
    }
  }
}

function syncLyrics(currentTime) {
  if (state.lyrics.length === 0) return;
  let active = -1;
  for (let i = 0; i < state.lyrics.length; i += 1) {
    if (currentTime >= state.lyrics[i].time) active = i;
    else break;
  }
  if (active === state.activeLyricIdx) return;
  state.activeLyricIdx = active;

  const nodes = els.lyricsContainer.querySelectorAll('.lyric-line');
  nodes.forEach((n, idx) => n.classList.toggle('active', idx === active));
  if (active >= 0 && nodes[active]) {
    nodes[active].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function switchTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  document.getElementById(`view-${tab}`).classList.remove('hidden');

  const titles = { home: 'Listen Now', search: 'Search', library: 'Library' };
  els.viewTitle.textContent = titles[tab];
  els.searchBarWrap.classList.toggle('hidden', tab !== 'search');
  if (tab === 'search') {
    setTimeout(() => els.searchInput.focus(), 50);
  }
}

async function loadHome() {
  if (state.homeTracks.length > 0) {
    renderTrackList(els.homeList, state.homeTracks);
  } else {
    els.homeList.innerHTML = '<div class="empty-state">Loading BitChord feed...</div>';
  }
  try {
    const res = await fetch('/api/home');
    const data = await res.json();
    if (Array.isArray(data.tracks) && data.tracks.length > 0) {
      state.homeTracks = data.tracks;
      localStorage.setItem('bitchord_home_cache', JSON.stringify(data.tracks));
      renderTrackList(els.homeList, state.homeTracks);
    } else if (state.homeTracks.length === 0) {
      els.homeList.innerHTML = '<div class="empty-state">No tracks returned. Try Search!</div>';
    }
  } catch {
    if (state.homeTracks.length === 0) {
      els.homeList.innerHTML = '<div class="empty-state">Failed to load feed. Check server connection.</div>';
    }
  }
}

let searchTimer = null;
async function performSearch(query) {
  if (!query) {
    state.searchTracks = [];
    els.searchList.innerHTML = '';
    els.searchStatus.textContent = 'Search YouTube Music tracks above';
    els.searchStatus.classList.remove('hidden');
    return;
  }
  els.searchStatus.textContent = `Searching "${query}"...`;
  els.searchStatus.classList.remove('hidden');
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    const data = await res.json();
    state.searchTracks = data.tracks || [];
    if (state.searchTracks.length === 0) {
      els.searchList.innerHTML = '';
      els.searchStatus.textContent = 'No results found.';
    } else {
      els.searchStatus.classList.add('hidden');
      renderTrackList(els.searchList, state.searchTracks);
    }
  } catch {
    els.searchStatus.textContent = 'Search failed. Please try again.';
  }
}

// Event Wiring
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

els.refreshHomeBtn.addEventListener('click', loadHome);

els.searchInput.addEventListener('input', () => {
  const val = els.searchInput.value.trim();
  els.clearSearchBtn.classList.toggle('hidden', !val);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => performSearch(val), 420);
});

els.searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    clearTimeout(searchTimer);
    performSearch(els.searchInput.value.trim());
    els.searchInput.blur();
  }
});

els.clearSearchBtn.addEventListener('click', () => {
  els.searchInput.value = '';
  els.clearSearchBtn.classList.add('hidden');
  performSearch('');
});

function togglePlayPause(e) {
  if (e) e.stopPropagation();
  if (state.useIframeFallback && ytPlayer && state.ytReady) {
    const st = ytPlayer.getPlayerState?.();
    const YTState = window.YT?.PlayerState;
    if (st === YTState?.PLAYING || st === YTState?.BUFFERING) {
      ytPlayer.pauseVideo();
    } else if (st === YTState?.PAUSED || st === YTState?.CUED) {
      ytPlayer.playVideo();
    } else {
      const track = currentTrack();
      if (track) ytPlayer.loadVideoById(track.id);
    }
    return;
  }
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

els.miniPlayBtn.addEventListener('click', togglePlayPause);
els.playBtn.addEventListener('click', togglePlayPause);
els.miniNextBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  playNext();
});
els.nextBtn.addEventListener('click', playNext);
els.prevBtn.addEventListener('click', playPrev);

els.likeBtn.addEventListener('click', () => toggleLike(currentTrack()));
els.addToPlaylistBtn.addEventListener('click', () => openAddToPlaylistModal(currentTrack()));

els.newPlaylistBtn.addEventListener('click', () => {
  state.pendingTrackForPlaylist = null;
  openCreatePlaylistModal();
});
els.cancelCreatePlaylist.addEventListener('click', closeCreatePlaylistModal);
els.confirmCreatePlaylist.addEventListener('click', () => createPlaylist(els.newPlaylistName.value));
els.newPlaylistName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') createPlaylist(els.newPlaylistName.value);
});

els.addModalNewPlaylist.addEventListener('click', openCreatePlaylistModal);
els.closeAddPlaylist.addEventListener('click', () => {
  state.pendingTrackForPlaylist = null;
  els.addPlaylistModal.classList.add('hidden');
});

els.backToLibraryBtn.addEventListener('click', () => {
  state.activePlaylistId = null;
  renderLibrary();
});

els.playPlaylistBtn.addEventListener('click', () => {
  const tracks = getPlaylistTracks(state.activePlaylistId);
  if (tracks.length > 0) playFromList(tracks, 0);
});

els.shuffleBtn.addEventListener('click', () => {
  state.shuffle = !state.shuffle;
  els.shuffleBtn.classList.toggle('active', state.shuffle);
});

els.repeatBtn.addEventListener('click', () => {
  const order = ['off', 'all', 'one'];
  state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
  els.repeatBtn.classList.toggle('active', state.repeat !== 'off');
  els.repeatBtn.title = `Repeat: ${state.repeat}`;
});

els.miniPlayer.addEventListener('click', () => {
  els.playerSheet.classList.remove('hidden');
  els.playerSheet.setAttribute('aria-hidden', 'false');
});

function closePlayerSheet() {
  els.playerSheet.classList.add('hidden');
  els.playerSheet.setAttribute('aria-hidden', 'true');
}

els.closeSheetBtn.addEventListener('click', closePlayerSheet);

// Swipe down on the player sheet to close (like Apple Music)
let touchStartY = null;
els.playerSheet.addEventListener('touchstart', (e) => {
  if (e.target.closest('.lyrics-container, .queue-list, #seek-slider')) return;
  touchStartY = e.touches[0]?.clientY ?? null;
}, { passive: true });

els.playerSheet.addEventListener('touchend', (e) => {
  if (touchStartY === null) return;
  const endY = e.changedTouches[0]?.clientY ?? touchStartY;
  if (endY - touchStartY > 70) {
    closePlayerSheet();
  }
  touchStartY = null;
}, { passive: true });

document.querySelectorAll('.mode-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    const mode = pill.dataset.mode;
    document.querySelectorAll('.mode-pill').forEach((p) => p.classList.toggle('active', p === pill));
    document.querySelectorAll('.sheet-panel').forEach((panel) => panel.classList.add('hidden'));
    document.getElementById(`mode-${mode}`).classList.remove('hidden');
  });
});

els.seekSlider.addEventListener('input', () => {
  state.isSeeking = true;
  const dur = state.useIframeFallback && ytPlayer ? (ytPlayer.getDuration?.() || 0) : audio.duration;
  if (Number.isFinite(dur) && dur > 0) {
    const target = (Number(els.seekSlider.value) / 100) * dur;
    els.timeCurrent.textContent = formatTime(target);
  }
});

els.seekSlider.addEventListener('change', () => {
  if (state.useIframeFallback && ytPlayer && state.ytReady) {
    const dur = ytPlayer.getDuration?.() || 0;
    if (dur > 0) ytPlayer.seekTo((Number(els.seekSlider.value) / 100) * dur, true);
  } else if (Number.isFinite(audio.duration)) {
    audio.currentTime = (Number(els.seekSlider.value) / 100) * audio.duration;
  }
  state.isSeeking = false;
});

audio.addEventListener('play', () => {
  els.miniPlayIcon.innerHTML = PAUSE_SVG;
  els.playIcon.innerHTML = PAUSE_SVG;
  els.playerArt.classList.remove('paused');
});

audio.addEventListener('pause', () => {
  els.miniPlayIcon.innerHTML = PLAY_SVG;
  els.playIcon.innerHTML = PLAY_SVG;
  els.playerArt.classList.add('paused');
});

audio.addEventListener('timeupdate', () => {
  const dur = audio.duration;
  const cur = audio.currentTime;
  if (Number.isFinite(dur) && dur > 0) {
    const pct = (cur / dur) * 100;
    els.miniProgressFill.style.width = `${pct}%`;
    if (!state.isSeeking) {
      els.seekSlider.value = String(pct);
      els.timeCurrent.textContent = formatTime(cur);
    }
    els.timeTotal.textContent = formatTime(dur);
  }
  syncLyrics(cur);
});

audio.addEventListener('ended', playNext);

audio.addEventListener('error', () => {
  const track = currentTrack();
  if (!state.useIframeFallback && track) {
    state.useIframeFallback = true;
    localStorage.setItem('bitchord_use_iframe', '1');
    audio.removeAttribute('src');
    els.miniArtist.textContent = 'Tap ▶ if paused';
    els.playerArtist.textContent = `${track.artist}`;
    if (state.ytReady && ytPlayer) {
      ytPlayer.loadVideoById(track.id);
    } else {
      state.pendingYtTrackId = track.id;
    }
    return;
  }
  const code = audio.error?.code;
  const msg = audio.error?.message || `Audio error (${code || 'unknown'})`;
  console.error('Audio element error:', code, msg);
  els.miniArtist.textContent = msg;
  els.playerArtist.textContent = msg;
});

els.installHintBtn.addEventListener('click', () => els.installModal.classList.remove('hidden'));
els.closeInstallModal.addEventListener('click', () => els.installModal.classList.add('hidden'));

renderLibrary();
loadHome();
