import express from 'express';
import { Innertube } from 'youtubei.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

let ytPromise = null;
async function getYT() {
  if (!ytPromise) {
    ytPromise = Innertube.create().catch((err) => {
      ytPromise = null;
      throw err;
    });
  }
  return ytPromise;
}

// Cache resolved stream URLs briefly (15 min) so Range requests from iOS Safari are instant
const streamCache = new Map();
const STREAM_TTL_MS = 15 * 60 * 1000;

function pickBestThumb(thumbnails) {
  if (!Array.isArray(thumbnails) || thumbnails.length === 0) return '';
  const raw = thumbnails[0]?.url || thumbnails[thumbnails.length - 1]?.url || '';
  return raw.replace(/=w\d+-h\d+/g, '=w544-h544');
}

function normalizeMusicItem(item) {
  const id = item.id || item.video_id;
  if (!id || typeof id !== 'string' || id.length !== 11) return null;
  const artists = Array.isArray(item.artists)
    ? item.artists.map((a) => a.name).filter(Boolean).join(', ')
    : item.author?.name || 'Unknown Artist';
  return {
    id,
    title: item.title?.toString() || 'Untitled',
    artist: artists || 'Unknown Artist',
    album: item.album?.name || '',
    duration: item.duration?.seconds || 0,
    durationText: item.duration?.text || '',
    thumbnail: pickBestThumb(item.thumbnail?.contents || item.thumbnails || item.thumbnail)
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/home', async (_req, res) => {
  try {
    const yt = await getYT();
    const songs = [];
    try {
      const explore = await yt.music.getExplore();
      for (const section of explore.sections || []) {
        for (const item of section.contents || []) {
          const norm = normalizeMusicItem(item);
          if (norm && !songs.some((s) => s.id === norm.id)) {
            songs.push(norm);
          }
          if (songs.length >= 20) break;
        }
        if (songs.length >= 20) break;
      }
    } catch {
      // Fallback to a popular music search if explore fails
    }

    if (songs.length === 0) {
      const search = await yt.music.search('top hits music', { type: 'song' });
      const items = search.songs?.contents || search.results || [];
      for (const item of items) {
        const norm = normalizeMusicItem(item);
        if (norm) songs.push(norm);
        if (songs.length >= 20) break;
      }
    }

    res.json({ tracks: songs });
  } catch (err) {
    console.error('Home error:', err);
    res.status(500).json({ error: 'Failed to load home feed' });
  }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ tracks: [] });

  try {
    const yt = await getYT();
    const tracks = [];
    const musicSearch = await yt.music.search(q, { type: 'song' });
    const items = musicSearch.songs?.contents || musicSearch.results || [];

    for (const item of items) {
      const norm = normalizeMusicItem(item);
      if (norm && !tracks.some((t) => t.id === norm.id)) {
        tracks.push(norm);
      }
      if (tracks.length >= 25) break;
    }

    // Fallback to general video search if music search returned nothing
    if (tracks.length === 0) {
      const vidSearch = await yt.search(q, { type: 'video' });
      for (const item of vidSearch.results || []) {
        if (item.type === 'Video' && item.id) {
          tracks.push({
            id: item.id,
            title: item.title?.toString() || 'Untitled',
            artist: item.author?.name || 'YouTube',
            album: '',
            duration: item.duration?.seconds || 0,
            durationText: item.duration?.text || '',
            thumbnail: pickBestThumb(item.thumbnails)
          });
        }
        if (tracks.length >= 20) break;
      }
    }

    res.json({ tracks });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

async function getAudioStreamInfo(id) {
  const cached = streamCache.get(id);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const yt = await getYT();
  let info;
  let format;
  for (const client of ['IOS', 'ANDROID', undefined]) {
    try {
      info = client ? await yt.getBasicInfo(id, { client }) : await yt.getBasicInfo(id);
      format =
        info.chooseFormat({ type: 'audio', quality: 'best', format: 'mp4' }) ||
        info.chooseFormat({ type: 'audio', quality: 'best' });
      if (format?.url) break;
    } catch {
      // try next client
    }
  }

  if (!format) {
    throw new Error('No audio format found');
  }

  const url = format.url || (await format.decipher(yt.session.player));
  const entry = {
    url,
    mimeType: format.mime_type?.split(';')[0] || 'audio/mp4',
    contentLength: format.content_length || null,
    expiresAt: Date.now() + STREAM_TTL_MS
  };
  streamCache.set(id, entry);
  return entry;
}

app.get('/api/stream', async (req, res) => {
  const id = String(req.query.id || '').trim();
  if (!id) return res.status(400).json({ error: 'Missing id' });

  try {
    const info = await getAudioStreamInfo(id);
    const headers = {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'
    };
    const rangeHeader = req.headers.range || (req.query.range ? `bytes=${req.query.range}` : null);
    if (rangeHeader) {
      headers['Range'] = rangeHeader;
    }

    const upstream = await fetch(info.url, { headers });
    if (!upstream.ok && upstream.status !== 206) {
      streamCache.delete(id);
      return res.status(upstream.status).end();
    }

    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || info.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    console.log(`[stream] id=${id} range=${req.headers.range || 'none'} status=${upstream.status}`);

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);

    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) return res.end();

    const reader = upstream.body.getReader();
    req.on('close', () => {
      reader.cancel().catch(() => {});
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    res.end();
  } catch (err) {
    console.error('Stream error:', err);
    streamCache.delete(id);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Stream failed' });
    } else {
      res.end();
    }
  }
});

function parseMp4ToHls(id, buf) {
  let off = 0;
  let initSize = 0;
  let sidxOff = -1;
  let sidxSize = 0;

  while (off + 8 <= buf.length) {
    const size = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (size < 8) break;
    if (type === 'moov') {
      initSize = off + size;
    } else if (type === 'sidx') {
      sidxOff = off;
      sidxSize = size;
      break;
    }
    off += size;
  }

  if (!initSize || sidxOff < 0 || sidxOff + sidxSize > buf.length) {
    throw new Error('Could not parse MP4 sidx box');
  }

  const version = buf.readUInt8(sidxOff + 8);
  const timescale = buf.readUInt32BE(sidxOff + 16);
  let cursor = sidxOff + 20;

  let firstOffset = 0;
  if (version === 0) {
    cursor += 4; // earliest_presentation_time
    firstOffset = buf.readUInt32BE(cursor);
    cursor += 4;
  } else {
    cursor += 8; // earliest_presentation_time
    firstOffset = Number(buf.readBigUInt64BE(cursor));
    cursor += 8;
  }

  cursor += 2; // reserved
  const refCount = buf.readUInt16BE(cursor);
  cursor += 2;

  let byteOffset = sidxOff + sidxSize + firstOffset;
  const segments = [];
  let maxDur = 1;

  for (let i = 0; i < refCount && cursor + 12 <= sidxOff + sidxSize; i += 1) {
    const refSize = buf.readUInt32BE(cursor) & 0x7fffffff;
    const subDur = buf.readUInt32BE(cursor + 4);
    cursor += 12;

    const durSec = subDur / timescale;
    if (durSec > maxDur) maxDur = durSec;
    segments.push({ durSec, refSize, byteOffset });
    byteOffset += refSize;
  }

  const streamUrl = `/api/stream?id=${encodeURIComponent(id)}`;
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.ceil(maxDur)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXT-X-MAP:URI="${streamUrl}",BYTERANGE="${initSize}@0"`
  ];

  for (const seg of segments) {
    lines.push(`#EXTINF:${seg.durSec.toFixed(6)},`);
    lines.push(`#EXT-X-BYTERANGE:${seg.refSize}@${seg.byteOffset}`);
    lines.push(streamUrl);
  }
  lines.push('#EXT-X-ENDLIST');
  return lines.join('\n');
}

app.get('/api/hls.m3u8', async (req, res) => {
  const id = String(req.query.id || '').trim();
  if (!id) return res.status(400).send('Missing id');

  try {
    const info = await getAudioStreamInfo(id);
    const upstream = await fetch(info.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
        Range: 'bytes=0-16383'
      }
    });
    if (!upstream.ok && upstream.status !== 206) {
      streamCache.delete(id);
      return res.status(upstream.status).end();
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    const playlist = parseMp4ToHls(id, buf);
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-store');
    res.send(playlist);
  } catch (err) {
    console.error('HLS error:', err);
    res.status(500).send('Failed to build HLS playlist');
  }
});

app.get('/api/lyrics', async (req, res) => {
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const duration = Number(req.query.duration || 0);

  if (!title) return res.json({ syncedLyrics: null, plainLyrics: null });

  try {
    const params = new URLSearchParams({ track_name: title });
    if (artist) params.set('artist_name', artist);
    if (duration > 0) params.set('duration', String(Math.round(duration)));

    let resp = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers: { 'User-Agent': 'BitChord-PWA/1.0' }
    });

    if (resp.ok) {
      const data = await resp.json();
      return res.json({
        syncedLyrics: data.syncedLyrics || null,
        plainLyrics: data.plainLyrics || null
      });
    }

    // Fallback search
    const searchParams = new URLSearchParams({ q: `${title} ${artist}`.trim() });
    resp = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
      headers: { 'User-Agent': 'BitChord-PWA/1.0' }
    });
    if (resp.ok) {
      const list = await resp.json();
      const first = Array.isArray(list) ? list[0] : null;
      return res.json({
        syncedLyrics: first?.syncedLyrics || null,
        plainLyrics: first?.plainLyrics || null
      });
    }

    res.json({ syncedLyrics: null, plainLyrics: null });
  } catch (err) {
    console.error('Lyrics error:', err);
    res.json({ syncedLyrics: null, plainLyrics: null });
  }
});

app.listen(PORT, () => {
  console.log(`BitChord PWA running on http://localhost:${PORT}`);
});
