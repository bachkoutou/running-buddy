'use strict';
/* Podcasts: the episodes we suggest, and Apple's free podcast search (no key needed).
   The sound always comes straight from the podcast's own server. */

const NEIL = 'https://sphinx.acast.com/p/open/s/5ebffbfa942ff02b4452d541/e/';
const RICK = 'https://podcasts.ricksteves.com/audio-tours/';
const tour = (name, title, about, mins = 0) => ({ id: 'rick-' + name, title, show: 'Rick Steves audio tours', mins, url: `${RICK}${name}.mp3`, about });

// `about` is matched with the run's title. Only episodes with a showId go on to the next one by themselves:
// Neil Oliver's feed has since moved from places to politics.
const SUGGESTED = [
  { id: '1000527926705', art: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts116/v4/ac/e7/41/ace741d1-7147-19ea-0c7b-702b636b5235/mza_11888131470809183259.jpeg/160x160bb.jpg', title: 'Edinburgh: sat on a volcano', show: 'Neil Oliver', mins: 35, url: NEIL + '60e322dc01c2ff0012354b5e/media.mp3', about: /edinburgh/i },
  { id: '1000498907133', art: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts126/v4/88/25/bb/8825bb42-d91b-5e0b-886c-f3466d674e16/mza_15381247644291226150.jpeg/160x160bb.jpg', title: 'Holy Island: the Vikings', show: 'Neil Oliver', mins: 35, url: NEIL + '5fafc7b3c4b09f389f00791d/media.mp3', about: /holy island/i },
  { id: '1000485553485', art: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts126/v4/56/8f/82/568f8202-2bb0-f60c-f32e-3eb8e17c79d5/mza_16340522779663005998.jpeg/160x160bb.jpg', title: 'Lake District: inventing heaven', show: 'Neil Oliver', mins: 39, url: NEIL + '5f15669522826e4ed02d0954/media.mp3', about: /lake district/i },
  { id: '1000490397982', title: 'Cornwall: dawn of a new age', show: 'Neil Oliver', mins: 37, url: NEIL + '5f55f1b36182fb0877725cc8/media.mp3', about: /cornwall/i },
  tour('rome-heart', 'Rome: the heart of the city', /rome/i, 68),
  { id: '1000643743437', title: 'Dolomites: the Great War', show: 'Dolomiti Sound Stories [EN]', showId: '1719305788', mins: 29, url: 'https://traffic.megaphone.fm/MNTHA2147461649.mp3', about: /dolomites/i },
  { id: '1000751687042', art: 'https://is1-ssl.mzstatic.com/image/thumb/Podcasts221/v4/2b/fa/f7/2bfaf7f2-370c-0954-03ec-c8c186124ef1/mza_13261847436096564318.jpg/160x160bb.jpg', title: 'Longer runs', show: 'Coach Bennett’s Podcast', showId: '1692035962', mins: 35, url: 'https://www.buzzsprout.com/2203409/episodes/18750450-longer-runs.mp3' },
  { id: '1000544791811', title: 'Tommy Rivs on surviving cancer', show: 'The Rich Roll Podcast', showId: '582272991', mins: 139, url: 'https://pdst.fm/e/pscrb.fm/rss/p/mgln.ai/e/1112/traffic.megaphone.fm/RRE9515608310.mp3' },
  tour('london-westminster', 'London: Westminster', /london/i),
  tour('paris-historic-walk', 'Paris: the historic centre', /paris/i),
  tour('prague-city-walk', 'Prague', /prague/i),
  tour('vienna-city-walk', 'Vienna', /vienna/i),
  tour('berlin-city-walk', 'Berlin', /berlin/i),
  tour('barcelona-city-walk', 'Barcelona', /barcelona/i),
  tour('sevilla-city-walk', 'Seville', /seville/i),
  tour('dublin-city-walk-one', 'Dublin', /dublin/i),
];

async function apple(path, params) {
  const region = /-([A-Z]{2})$/.exec(navigator.language)?.[1];
  const url = `https://itunes.apple.com/${path}?${new URLSearchParams({ ...params, media: 'podcast', ...(region ? { country: region } : {}) })}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) return (await res.json()).results;
    if (attempt) throw new Error('busy');
    await new Promise(r => setTimeout(r, 1500));     // Apple turns some requests away when it is busy
  }
}
const toShow = r => ({ id: String(r.collectionId), name: r.collectionName, by: r.artistName || '', art: r.artworkUrl100 || r.artworkUrl160 || '' });
const toEpisodes = results => results
  .filter(r => r.wrapperType === 'podcastEpisode' && r.episodeUrl && r.episodeContentType !== 'video')
  .map(r => ({
    id: String(r.trackId), title: r.trackName, show: r.collectionName, showId: String(r.collectionId), art: r.artworkUrl160 || '',
    mins: Math.round((r.trackTimeMillis || 0) / 6e4), date: r.releaseDate || '', url: r.episodeUrl.replace(/^http:/, 'https:'),
  }));

async function findPodcasts(term) {
  const [shows, episodes] = await Promise.all([
    apple('search', { term, entity: 'podcast', limit: 6 }),
    apple('search', { term, entity: 'podcastEpisode', limit: 20 }),
  ]);
  return { shows: shows.map(toShow), episodes: toEpisodes(episodes) };
}
// The newest 200 episodes, newest first. Apple gives no more than that.
async function readShow(id) {
  const results = await apple('lookup', { id, entity: 'podcastEpisode', limit: 200 });
  const show = results.find(r => r.kind === 'podcast');
  return { show: show && toShow(show), episodes: toEpisodes(results).sort((a, b) => b.date.localeCompare(a.date)) };
}
// What a pasted link is: a show or an episode on Apple Podcasts, or a sound file.
function readLink(text) {
  let url;
  try { url = new URL(text.trim()); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (/(^|\.)apple\.com$/.test(url.hostname)) {
    const showId = /\/id(\d+)/.exec(url.pathname)?.[1];
    return showId ? { showId, episodeId: url.searchParams.get('i') } : { unknown: true };
  }
  if (!/\.(mp3|m4a|aac|ogg|wav)$/i.test(url.pathname)) return { unknown: true };
  url.protocol = 'https:';
  const name = decodeURIComponent(url.pathname.split('/').pop()).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ');
  return { episode: { id: url.href, title: name, show: url.hostname.replace(/^www\./, ''), mins: 0, url: url.href } };
}
