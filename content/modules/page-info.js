// Extraction des informations de la vidéo courante depuis la page YouTube.

const YT_HOSTS = ['www.youtube.com', 'm.youtube.com', 'music.youtube.com'];

export function isYoutubePage() {
  return YT_HOSTS.includes(location.hostname);
}

export function getVideoId() {
  if (location.pathname !== '/watch') return null;
  const params = new URLSearchParams(location.search);
  return params.get('v') || null;
}

function parseIsoDuration(iso) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!match) return null;
  const [, h, m, s] = match;
  return (Number(h || 0) * 3600) + (Number(m || 0) * 60) + Number(s || 0);
}

function text(selector) {
  const el = document.querySelector(selector);
  return el ? el.textContent.trim() : '';
}

// Renvoie les champs du modèle de données, ou null si ce n'est pas une page vidéo.
export function readPageInfo() {
  const videoId = getVideoId();
  if (!videoId) return null;

  let title = text('h1.ytd-watch-metadata yt-formatted-string')
    || text('h1.title yt-formatted-string');
  if (!title) {
    title = document.title.replace(/ - YouTube$/, '').trim();
  }

  const channel = text('#owner #channel-name a')
    || text('ytd-channel-name a')
    || text('.ytd-video-owner-renderer a');

  const durationSec = parseIsoDuration(
    document.querySelector('meta[itemprop="duration"]')?.content || ''
  );

  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title,
    channel,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationSec: Number.isFinite(durationSec) ? durationSec : 0,
    addedAt: Date.now(),
    positionMs: 0
  };
}
