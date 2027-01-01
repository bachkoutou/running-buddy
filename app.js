'use strict';
const $ = id => document.getElementById(id);

/* ---------- saved on this device ---------- */
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem('rb.' + k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem('rb.' + k, JSON.stringify(v)); } catch { /* private browsing */ } },
};
const KM_PER_MI = 1.609344;
const toUser = km => units === 'mi' ? km / KM_PER_MI : km;
const FILMED_KMH = { run: 10, walk: 5 };       // starting guess, corrected with the scenery buttons
let units = store.get('units', 'km');
let kind = 'run', type = '', goal = '';   // goal: '', '5d' (5 km or miles) or '30t' (minutes)
let quality = '';     // by the best a video offers: '', 'hd' (720p and up), 'sd' (480p and lower) or 'ld' (360p and lower)
let shown = { list: [], heading: '', local: true };
let searchNo = 0;

/* ---------- library ---------- */
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  if (tag === 'b') e.dir = 'auto';      // titles come in any language, also right to left
  e.append(...kids);
  return e;
}
const decode = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const filmedAt = v => store.get('filmed.' + v.id, v.km ? v.km / v.mins * 60 : FILMED_KMH[v.kind]);
const lengthKm = v => v.km || filmedAt(v) * v.mins / 60;
const dist = km => { const d = toUser(km); return `${d < 10 ? +d.toFixed(1) : Math.round(d)} ${units === 'mi' ? 'mi' : 'km'}`; };
function readGoal() {
  const n = parseInt(goal, 10);
  if (!n) return null;
  return goal.endsWith('t') ? { minutes: n, label: `${n} minutes` } : { km: units === 'mi' ? n * KM_PER_MI : n, label: `${n} ${units === 'mi' ? 'miles' : 'km'}` };
}
const about = v => v.mins ? `${v.mins} min · ${v.km ? '' : 'about '}${dist(lengthKm(v))}` : v.channel;

// A still from the video itself, because covers are full of text. Search results have no chosen frame, so they keep the cover.
function picture(v, big) {
  const url = name => `https://i.ytimg.com/vi/${v.id}/${name}.jpg`;
  const names = v.frame ? [...(big ? ['maxres' + v.frame] : []), 'hq' + v.frame, 'mqdefault'] : [...(big ? ['maxresdefault'] : []), 'mqdefault'];
  const img = el('img', { alt: '', loading: big ? 'eager' : 'lazy' });
  const next = () => { if (names.length) img.src = url(names.shift()); };
  img.onerror = next;
  img.onload = () => { if (img.naturalWidth <= 120) next(); };   // YouTube's grey "no picture" image
  next();
  return img;
}
/* YouTube tells high definition (720p or more) from the rest, never the exact size. Below that, it makes a 640 by 480 cover only for
   videos big enough, so a video without one is most likely 360p or less. Nothing tells 240p from 360p. */
const def = v => v.def || (v.frame ? LOW[v.id] || 'hd' : '');
const heights = y => y?.contentDetails.definition !== 'sd' ? y?.contentDetails.definition || '' : y.snippet.thumbnails?.standard ? 'sd' : 'ld';
const RANGE = { hd: '720p and up', sd: '480p and lower', ld: '360p and lower' };
const inRange = v => !quality || def(v) === quality || (quality === 'sd' && def(v) === 'ld');
const rank = v => ({ ld: 0, sd: 1 })[def(v)] ?? 2;
const lowFirst = (a, b) => rank(a) - rank(b);
function card(v) {
  const b = el('button', { type: 'button', className: 'card' }, el('span', { className: 'pic' }, picture(v)), el('b', { textContent: v.title }), el('small', { textContent: about(v) + (def(v) ? ` · ${RANGE[def(v)]}` : '') }));
  b.onclick = () => startRun(v);
  return el('li', {}, b, plusButton(v));
}

function show(list, heading, local = true) { shown = { list, heading, local }; drawList(); }
function drawHome() {
  drawUnfinished();
  const waiting = id => runs.some(x => x.paused && x.video.id === id);      // already offered above
  const last = RUNS.find(v => v.id === store.get('last', '') && !waiting(v.id));
  const now = new Date(), day = Math.floor((now - now.getTimezoneOffset() * 6e4) / 864e5);
  const picks = FEATURED.filter(id => !waiting(id)), today = (picks.length ? picks : FEATURED);
  const v = last || RUNS.find(x => x.id === today[day % today.length]);
  $('hero').replaceChildren(picture(v, true), el('span', { className: 'words' },
    el('small', { textContent: last ? 'Run it again' : 'Today’s run' }), el('b', { textContent: v.title }), el('small', { textContent: about(v) })),
    el('span', { className: 'start', textContent: 'Start' }));
  $('hero').onclick = () => startRun(v);

  const list = RUNS.filter(x => x.kind === 'run' && x !== v);
  list.sort((a, b) => FEATURED.includes(b.id) - FEATURED.includes(a.id));
  const five = units === 'mi' ? 3 * KM_PER_MI : 5;
  const row = (title, items, open) => {
    const all = el('button', { type: 'button', className: 'all', textContent: 'See all' });
    all.onclick = () => { open(); syncFilters(); drawList(); scrollTo(0, 0); };
    return el('section', {}, el('h2', { textContent: title }), all, el('ul', { className: 'row' }, ...items.slice(0, 12).map(card)));
  };
  $('rows').replaceChildren(
    row('Mountains', list.filter(x => x.type === 'mountains'), () => { type = 'mountains'; }),
    row(`About ${dist(five)}`, list.filter(x => Math.abs(lengthKm(x) - five) < 0.7), () => { goal = units === 'mi' ? '3d' : '5d'; }),
    row('By the sea', list.filter(x => x.type === 'coast'), () => { type = 'coast'; }),
    row('City streets', list.filter(x => x.type === 'city'), () => { type = 'city'; }),
    row('Forests and lakes', list.filter(x => x.type === 'nature'), () => { type = 'nature'; }),
    row('Long runs', list.filter(x => lengthKm(x) >= 13), () => { goal = units === 'mi' ? '9d' : '15d'; }),
    row('Walks', RUNS.filter(x => x.kind === 'walk'), () => { kind = 'walk'; }),
  );
}
function drawList() {
  const { local, heading } = shown, g = readGoal();
  $('types').hidden = !local;
  const home = shown.list === RUNS && kind === 'run' && !type && !goal && !quality;
  $('home').hidden = !home;
  $('found').hidden = home;
  $('clear').hidden = home;
  if (home) return drawHome();
  let list = shown.list.filter(v => !local || (v.kind === kind && (!type || v.type === type)));
  const before = list.length;
  if (g) {
    list = list.filter(v => v.mins && (g.km ? lengthKm(v) >= g.km * 0.97 : v.mins >= g.minutes));
    list.sort((a, b) => g.km ? lengthKm(a) - lengthKm(b) : a.mins - b.mins);
  }
  const long = list.length;
  list = list.filter(inRange);
  list = [...list].sort(lowFirst);
  const what = kind === 'walk' ? 'walk' : 'run';
  $('heading').textContent = heading || `${list.length} ${what}${list.length === 1 ? '' : 's'}${g ? ` of ${g.label} or more` : ''}`;
  $('empty').textContent = long || !before ? '' : `None of these ${before} is long enough for ${g.label}. Choose a shorter length.`;
  if (!list.length && !before && local && !$('note').textContent) $('empty').textContent = 'Nothing here yet. Try another type of place.';
  if (long && !list.length) $('empty').textContent = `None of these ${long} is ${RANGE[quality]}.`;
  if ('sd ld'.includes(quality || '-') && list.length < 6) {      // rare among filmed runs, so say why the list is short
    const why = local ? 'Almost every video in the app is 720p and up. Search for a place to find others on YouTube.' : 'Few running videos are filmed this low. Try Walks, a bigger place or a country.';
    $('empty').textContent += `${$('empty').textContent ? ' ' : ''}${why}`;
  }
  $('results').replaceChildren(...list.map(card));
}

function minutes(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(iso || '');
  return m ? (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

async function yt(path, params) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams({ ...params, key: store.get('key', '') }));
  const body = await r.json().catch(() => ({}));
  if (r.ok) return body;
  const reason = body.error?.errors?.[0]?.reason || '';
  const details = JSON.stringify(body.error || '');
  if (/quota|rateLimit/i.test(reason)) throw Error('You have used today’s free searches. They come back at midnight Pacific time.');
  if (/API_KEY_INVALID|keyInvalid|not valid/i.test(details)) throw Error('YouTube did not accept the search key. Check it in Settings.');
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(details)) throw Error('The YouTube Data API is not enabled for this key yet. If you just enabled it, wait a few minutes.');
  throw Error(body.error?.message ? decode(body.error.message) : 'YouTube search did not answer. Try again.');
}

async function findVideos(cacheKey, params) {
  const hit = store.get(cacheKey);
  if (hit && Date.now() - hit.at < 7 * 864e5) return hit.list;
  const found = await yt('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: 24, ...params });
  const ids = found.items.map(i => i.id.videoId);
  const info = ids.length ? await yt('videos', { part: 'snippet,contentDetails', id: ids.join() }) : { items: [] };
  const known = Object.fromEntries(info.items.map(i => [i.id, i]));
  const list = found.items.map(i => ({
    id: i.id.videoId, title: decode(i.snippet.title), channel: decode(i.snippet.channelTitle), mins: minutes(known[i.id.videoId]?.contentDetails.duration), def: heights(known[i.id.videoId]),
  }));
  store.set(cacheKey, { at: Date.now(), list });
  return list;
}
async function searchYouTube(place, k) {
  const low = quality === 'sd' || quality === 'ld';      // one search serves both
  const list = await findVideos(`s4.${k}.${low ? 'low' : quality}.${plain(place)}`, {
    ...(low ? { videoDefinition: 'standard', maxResults: 50 } : quality ? { videoDefinition: 'high' } : {}),
    videoDuration: 'long', q: k === 'walk' ? `${place} virtual walk ${low ? '' : '4k '}walking tour` : `${place} virtual run treadmill running POV`,
  });
  return list.map(v => ({ ...v, km: 0, place, kind: k }));
}

async function search() {
  const place = $('place').value.trim();
  if (listLink(place)) { $('place').value = ''; goTab('programs'); openPrograms(); addPlaylist([listLink(place)]); return; }
  const mine = ++searchNo;
  $('more').hidden = true;
  if (!place) { $('note').textContent = ''; show(RUNS, ''); return; }
  const words = plain(place).split(/\s+/);
  const local = RUNS.filter(r => { const t = plain(`${r.title} ${r.tags} ${r.type}`); return words.every(w => t.includes(w)); });
  const manual = text => {
    $('note').textContent = text;
    $('yt').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${place} ${kind === 'walk' ? 'virtual walk 4k' : 'virtual run treadmill'}`);
    $('more').hidden = false;
    $('needkey').hidden = !!store.get('key', '');
    show(local, '');
    if (!local.length) $('heading').textContent = '';
  };
  if (!store.get('key', '')) {
    manual(local.length ? 'These are the runs already in the app.' : `Nothing in the app for ${place} yet.`);
    return;
  }
  $('note').textContent = `Searching for ${place}…`;
  try {
    const list = await searchYouTube(place, kind);
    if (mine !== searchNo) return;
    if (!list.length) { manual(`No long ${kind === 'walk' ? 'walks' : 'runs'}${quality ? ` in ${RANGE[quality]}` : ''} found for ${place}. Try ${kind === 'walk' ? 'a bigger place nearby' : 'Walks, or a bigger place nearby'}.`); return; }
    $('note').textContent = '';
    show(list, `${kind === 'walk' ? 'Walks' : 'Runs'} in ${place}`, false);
  } catch (e) {
    if (mine === searchNo) manual(e instanceof TypeError ? 'No connection to YouTube search.' : e.message);
  }
}

function videoId(text) {
  const m = /(?:youtu\.be\/|[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{11})(?![\w-])/.exec(text) || /^([\w-]{11})$/.exec(text.trim());
  return m && m[1];
}

$('search').onsubmit = e => { e.preventDefault(); $('place').blur(); search(); };
$('place').addEventListener('input', () => { if (!$('place').value) search(); });
function drawGoals() {
  const u = units === 'mi' ? 'mi' : 'km';
  const goals = [['', 'Any length'], ...(units === 'mi' ? [2, 3, 6, 9] : [3, 5, 10, 15]).map(n => [`${n}d`, `${n} ${u}`]), ['30t', '30 min'], ['45t', '45 min'], ['60t', '60 min']];
  if (!goals.some(g => g[0] === goal)) goal = '';
  $('goals').replaceChildren(...goals.map(([value, textContent]) => el('option', { value, textContent })));
  syncFilters();
}
function syncFilters() {
  $('kinds').value = kind; $('goals').value = goal; $('types').value = type; $('quality').value = quality;
  for (const s of [$('goals'), $('types'), $('kinds'), $('quality')]) s.classList.toggle('on', s.selectedIndex > 0);
}
$('kinds').onchange = e => { kind = e.target.value; syncFilters(); if ($('place').value.trim()) search(); else drawList(); };
$('goals').onchange = e => { goal = e.target.value; syncFilters(); drawList(); };
$('types').onchange = e => { type = e.target.value; syncFilters(); drawList(); };
// A search asks YouTube for that range only, so none are lost among the others.
$('quality').onchange = e => { quality = e.target.value; syncFilters(); if ($('place').value.trim()) search(); else drawList(); };
$('clear').onclick = () => { kind = 'run'; goal = ''; type = ''; quality = ''; $('place').value = ''; syncFilters(); search(); };
drawGoals();
for (const [open, sheet] of [['gear', 'settings'], ['needkey', 'settings']]) $(open).onclick = () => $(sheet).showModal();
$('closesettings').onclick = () => $('settings').close();
$('settings').onclick = e => { if (e.target === $('settings')) $('settings').close(); };
$('paste').onsubmit = e => {
  e.preventDefault();
  const id = videoId($('link').value);
  if (!id) { $('note').textContent = 'That is not a YouTube video link. Copy it with Share, then Copy link.'; return; }
  $('link').value = '';
  startRun({ id, title: '', channel: '', mins: 0, km: 0, place: $('place').value.trim(), kind });
};
$('units').value = units;
$('units').onchange = e => { units = e.target.value; store.set('units', units); drawGoals(); drawList(); };
$('key').value = store.get('key', '');
$('keyform').onsubmit = e => {
  e.preventDefault();
  store.set('key', $('key').value.trim());
  $('keynote').textContent = $('key').value.trim() ? 'Saved. Search for a place to try it.' : 'Key removed.';
};

/* ---------- the run ---------- */
const PLAYING = 1, PAUSED = 2, BUFFERING = 3, ENDED = 0;
const ytReady = new Promise(done => { window.onYouTubeIframeAPIReady = done; });
document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));

let run = null;

/* ---------- listening: music or a podcast, in a second, separate player, so it never follows the pace ---------- */
// '' is off, 'yt:<id>' plays a YouTube video, 'pl:<id>' a YouTube playlist, 'pod' the chosen podcast episode.
let music = store.get('music', '');
const audio = new Audio();

let myMusic = store.get('myMusic', store.get('ownMix', '') ? [{ id: store.get('ownMix', ''), title: '' }] : []);   // YouTube videos added by hand: { id, title, mins }
const mixTitle = m => m.title || 'YouTube link';

let lists = store.get('lists', []);        // YouTube playlists: { id, title, videos: [{ id, title }], at: the video to play }
let places = store.get('places', {});      // place in long YouTube videos: { <id>: { at: seconds, when } }
const youTube = () => /^(yt|pl):/.test(music);
const listOf = value => value.startsWith('pl:') ? lists.find(l => l.id === value.slice(3)) : undefined;
function mixId() {
  const list = listOf(music);
  return list ? list.videos[list.at].id : music.startsWith('yt:') ? music.slice(3) : '';
}
if (music !== 'pod' && !music.startsWith('yt:') && !listOf(music)) music = '';
if (music.startsWith('yt:') && !myMusic.some(m => m.id === mixId())) myMusic = [{ id: mixId(), title: '' }, ...myMusic];     // it was one of our old suggestions
/* Titles in a playlist often repeat the series and the speaker. Drop the parts made of words that most titles share,
   so "01 / Repentance / The series / The speaker" reads "01 · Repentance". */
function videoNames(list) {
  const words = s => s.replace(/\u0640/g, '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  const titles = list.videos.map(v => v.title), known = titles.filter(Boolean), count = new Map();
  for (const t of known) for (const w of new Set(words(t))) count.set(w, (count.get(w) || 0) + 1);
  const shared = part => { const all = words(part); return all.length > 1 && all.filter(w => count.get(w) > known.length / 2).length >= all.length * 0.7; };
  return titles.map((t, i) => {
    if (!t) return `Video ${i + 1}`;
    if (known.length < 4) return t;
    const parts = t.split(/\s*[/|–—•]\s*|\s+-\s+|-\s*$/).filter(Boolean), kept = parts.filter(p => !shared(p));
    return kept.length && kept.length < parts.length ? kept.join(' · ') : t;
  });
}
const videoName = (list, i) => videoNames(list)[i];

// Videos and playlists share one order, and play one after the other. New ones go to the end.
let order = store.get('order', []);
function myItems() {
  const all = [...lists.map(l => 'pl:' + l.id), ...myMusic.map(m => 'yt:' + m.id)];
  return [...order.filter(v => all.includes(v)), ...all.filter(v => !order.includes(v))];
}
function keepOrder(items = myItems()) {
  order = items;
  store.set('order', order);
}
keepOrder();
const videosInAll = () => myMusic.length + lists.reduce((n, l) => n + l.videos.length, 0);

function musicChoices() {
  const long = m => m < 100 ? `${m} min` : `${+(m / 60).toFixed(1)} h`;
  const place = m => places[m.id] ? `Continues at ${clock(places[m.id].at)}` : m.mins ? long(m.mins) : 'YouTube';
  return [
    ['My music', myItems().map(value => {
      const l = listOf(value), m = l || myMusic.find(x => 'yt:' + x.id === value);
      return [value, l ? l.title : mixTitle(m), l ? `Playlist · ${l.at ? `${l.at + 1} of ${l.videos.length}` : `${l.videos.length} videos`}` : place(m)];
    })],
    ['No music here', [['', 'Off', 'Or use your own music app']]],
  ];
}
const still = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
function musicRow(value, name, note, pick = () => setMusic(value), id = '') {
  const b = el('button', { type: 'button', className: 'pick' }, ...(id ? [cover(still(id), 'wide')] : []), el('span', {}, el('b', { textContent: name }), el('small', { textContent: note })));
  b.setAttribute('aria-pressed', music === value);
  b.onclick = () => { pick(); $('listening').close(); };
  return b;
}
function drawMusicChoices() {
  musicAsk++;
  const mine = lists.length + myMusic.length;
  $('mixnote').textContent = mine ? '' : 'Paste a link from YouTube to add your music. It stays here for your next runs.';
  $('findmusic').hidden = true;
  $('musiclist').replaceChildren(...musicChoices().flatMap(([label, rows]) => label !== 'My music'
    ? group(label, rows.map(([value, name, note]) => musicRow(value, name, note)))
    : [...group(label, rows.map(myRow)), ...(mine ? [el('p', { className: 'credit', textContent: mine > 1 ? 'Plays from top to bottom. Drag the lines to change the order, swipe left to delete.' : 'Swipe left to delete.' })] : [])]));
}
function myRow([value, name, note]) {
  const list = listOf(value);
  const pick = musicRow(value, name, note, undefined, list ? list.videos[list.at].id : value.slice(3));
  if (list) pick.onclick = () => openList(list);
  const handle = dragHandle(name);
  handle.hidden = myItems().length < 2;
  const row = swipeRow(pick, [['delete', 'Delete', () => {
    if (music === value) setMusic('');
    myMusic = myMusic.filter(m => 'yt:' + m.id !== value);
    lists = lists.filter(l => 'pl:' + l.id !== value);
    store.set('myMusic', myMusic);
    store.set('lists', lists);
    keepOrder();
    drawMusicChoices();
  }]], name, handle);
  row.dataset.value = value;
  draggable(row, handle, () => keepOrder([...$('musiclist').querySelectorAll('[data-value]')].map(r => r.dataset.value)));
  return row;
}
function dragHandle(name) {
  const handle = el('button', { type: 'button', className: 'handle', innerHTML: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14M5 15h14"/></svg>' });
  handle.setAttribute('aria-label', `Move ${name}. Use the up and down arrow keys.`);
  return handle;
}
function draggable(row, handle, save) {
  const beside = side => { const r = row[side]; return r?.dataset.value ? r : null; };
  // The neighbours move around the row being dragged, so the finger never loses it.
  const up = () => beside('previousElementSibling') && row.after(row.previousElementSibling);
  const down = () => beside('nextElementSibling') && row.before(row.nextElementSibling);
  handle.onpointerdown = e => { handle.setPointerCapture(e.pointerId); row.classList.add('dragging'); };
  handle.onpointermove = e => {
    if (!row.classList.contains('dragging')) return;
    const middle = r => { const box = r.getBoundingClientRect(); return box.top + box.height / 2; };
    const above = beside('previousElementSibling'), below = beside('nextElementSibling');
    if (above && e.clientY < middle(above)) up(); else if (below && e.clientY > middle(below)) down();
  };
  handle.onpointerup = handle.onpointercancel = () => { row.classList.remove('dragging'); save(); };
  handle.onkeydown = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    if (e.key === 'ArrowUp') up(); else down();
    save();
  };
}
// A row with actions behind it. It scrolls sideways inside its own box, so the swipe is the phone's own and needs no code.
function swipeRow(pick, actions, name, ...after) {
  const row = el('div', { className: 'swipe' }, pick, el('div', { className: 'actions' }, ...actions.map(([className, textContent, onclick]) => el('button', { type: 'button', className, textContent, onclick }))));
  const more = el('button', { type: 'button', className: 'more', textContent: '⋯' });     // with a mouse there is no swipe
  more.setAttribute('aria-label', `Options for ${name}`);
  more.onclick = () => row.scrollTo({ left: row.scrollLeft > 20 ? 0 : 999, behavior: 'smooth' });
  return el('div', { className: 'runrow' }, row, more, ...after);
}
/* A YouTube playlist: its videos in order, going on by itself from run to run.
   YouTube's own player can read a public playlist, up to 200 videos, so this needs no key. It has to be shown while it reads. */
async function readList(id, place) {
  const box = el('div');
  if (place) place.replaceChildren(box); else $('musiclist').replaceChildren(el('div', { className: 'reading' }, box));
  await ytReady;
  let player, timer;
  try {
    return await new Promise((done, fail) => {
      timer = setTimeout(fail, 20000);
      player = new YT.Player(box, {
        width: '100%', height: '100%', playerVars: { listType: 'playlist', list: id, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => {
            let tries = 0;
            (function look() {
              const ids = player.getPlaylist?.();
              if (ids?.length) done([...new Set(ids)]);
              else if (++tries > 12) fail();
              else setTimeout(look, 500);
            })();
          },
          onError: () => { if (!player.getPlaylist?.()?.length) fail(); },
        },
      });
    });
  } finally { clearTimeout(timer); player?.destroy?.(); }
}
const listLink = text => /[?&]list=([\w-]{10,})/.exec(text)?.[1];
async function titleOf(url) {
  const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/' + url));
  return r.ok ? String((await r.json()).title || '') : '';
}
async function addList(id, startAt) {
  const ask = ++musicAsk, known = lists.find(l => l.id === id);
  $('findmusic').hidden = true;
  $('mixnote').textContent = 'Reading the playlist…';
  let ids, title = '';
  try { [ids, title] = await Promise.all([readList(id), titleOf('playlist?list=' + id).catch(() => '')]); } catch { ids = null; }
  if (ask !== musicAsk) return;
  if (!ids) { drawMusicChoices(); $('mixnote').textContent = 'YouTube did not open this playlist. It has to be Public or Unlisted, not Private.'; return; }
  const now = known?.videos[known.at].id, names = new Map(known?.videos.map(v => [v.id, v.title]));
  const list = { id, title: title || known?.title || 'YouTube playlist', videos: ids.map(v => ({ id: v, title: names.get(v) || '' })), at: Math.max(0, ids.indexOf(startAt || now)) };
  lists = known ? lists.map(l => l === known ? list : l) : [list, ...lists];
  store.set('lists', lists);
  keepOrder();
  prepareMix();
  openList(list);
}
// A few rows, and the whole list only when asked for.
function fewRows(label, few, all, what) {
  if (all.length <= few.length + 1) return group(label, all);
  const more = el('button', { type: 'button', className: 'goon', textContent: `Show all ${all.length} ${what}` });
  const box = el('div', {}, ...group(label, few), more);
  more.onclick = () => box.replaceChildren(...group(`All ${what}`, all));
  return [box];
}
function openList(list) {
  const ask = ++musicAsk;
  $('mixnote').textContent = '';
  $('mixlink').value = '';
  $('findmusic').hidden = true;
  const play = i => { list.at = i; store.set('lists', lists); setMusic('pl:' + list.id); };
  const back = el('button', { type: 'button', className: 'all', textContent: '‹ All music' });
  back.onclick = drawMusicChoices;
  const update = el('button', { type: 'button', className: 'round', innerHTML: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.500-5.800L20 8.500M20 4v4.500h-4.500"/></svg>' });
  update.setAttribute('aria-label', 'Look for new videos in this playlist');
  update.onclick = () => addList(list.id);
  const now = list.videos[list.at], place = places[now.id];
  const nowName = el('b');
  const go = el('button', { type: 'button', className: 'resume' }, picture(now, true),
    el('span', { className: 'words' }, el('small', { textContent: `${list.at + 1} of ${list.videos.length}${place ? ` · from ${clock(place.at)}` : ''}` }), nowName),
    el('span', { className: 'start', textContent: list.at || place ? 'Continue' : 'Play' }));
  go.onclick = () => { play(list.at); $('listening').close(); };
  const rows = list.videos.map((v, i) => {
    const row = musicRow('', '', [`Video ${i + 1}`, places[v.id] && `continues at ${clock(places[v.id].at)}`].filter(Boolean).join(' · '), () => play(i), v.id);
    row.setAttribute('aria-pressed', i === list.at);
    return row;
  });
  const drawNames = () => {
    const names = videoNames(list);
    rows.forEach((row, i) => { row.querySelector('b').textContent = names[i]; });
    nowName.textContent = names[list.at];
  };
  drawNames();
  const next = rows.slice(list.at + 1, list.at + 5);
  $('musiclist').replaceChildren(back,
    el('div', { className: 'show' }, el('span', {}, el('b', { textContent: list.title }), el('small', { textContent: `${list.videos.length} videos` })), update),
    go, ...fewRows(next.length ? 'Up next' : 'All videos', next.length ? next : rows.slice(0, 4), rows, 'videos'));
  $('listening').scrollTop = 0;
  // Names arrive one by one; they are kept, so this happens once.
  const missing = list.videos.map((v, i) => i).filter(i => !list.videos[i].title);
  missing.sort((x, y) => Math.abs(x - list.at) - Math.abs(y - list.at));
  const worker = async () => {
    while (missing.length && ask === musicAsk && $('listening').open) {
      const i = missing.shift();
      list.videos[i].title = await titleOf('watch?v=' + list.videos[i].id).catch(() => '');
      drawNames();
    }
  };
  if (missing.length) Promise.all([1, 2, 3, 4, 5].map(worker)).then(() => { store.set('lists', lists); drawMusicName(); });
}
// With a search key this searches YouTube here; without one, it opens YouTube to copy a link from.
let musicAsk = 0;
async function searchMusic(text) {
  if (!text) { drawMusicChoices(); return; }
  const id = videoId(text), listId = listLink(text);
  if (listId) { addList(listId, id); return; }
  if (id) { addMix({ id, title: '' }); $('listening').close(); return; }
  const ask = ++musicAsk;
  const manual = why => {
    $('mixnote').textContent = why;
    $('ytmusic').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(text);
    $('ytmusic').textContent = `Find “${text}” on YouTube`;
    $('musickey').hidden = !!store.get('key', '');
    $('findmusic').hidden = false;
  };
  if (/^https?:/i.test(text)) { $('mixnote').textContent = 'That is not a YouTube video or playlist link. In YouTube, use Share, then Copy link.'; return; }
  if (!store.get('key', '')) { manual('Find it on YouTube, copy its link, and paste it above.'); return; }
  $('findmusic').hidden = true;
  $('mixnote').textContent = 'Searching…';
  try {
    const list = await findVideos(`s2.music.${plain(text)}`, { q: text });
    if (ask !== musicAsk) return;
    $('mixnote').textContent = list.length ? '' : `Nothing found for “${text}”.`;
    $('musiclist').replaceChildren(...group('On YouTube', list.map(v => musicRow('yt:' + v.id, v.title, [v.channel, v.mins && `${v.mins} min`].filter(Boolean).join(' · '), () => addMix(v), v.id))));
  } catch (e) {
    if (ask === musicAsk) manual(e instanceof TypeError ? 'No connection to YouTube search.' : e.message);
  }
}
function musicName() {
  if (music === 'pod') return [episode.title, podNews()];
  const list = listOf(music);
  if (list) return [videoName(list, list.at), `${list.title} · ${list.at + 1} of ${list.videos.length}`];
  if (!music) return ['Nothing playing', 'Choose music or a podcast'];
  for (const [label, rows] of musicChoices()) for (const [value, name] of rows) if (value === music) return [name, label];
  return ['Music', ''];
}
function drawMusicName() {
  const [name, note] = musicName();
  document.querySelectorAll('.musicbar').forEach(bar => {
    bar.querySelector('b').textContent = name;
    bar.querySelector('small').textContent = note;
  });
}
function setMusic(value) {
  stopMusic(value.includes(':'));      // keeps the place in a podcast before moving on
  music = value;
  store.set('music', value);
  if (run) startMusic(); else { drawMusicName(); prepareMix(); }
}
function startMusic() {
  const mix = mixId();
  stopMusic(!!mix);
  $('mix').hidden = !mix;
  const pod = music === 'pod';
  $('next').hidden = !mix || videosInAll() < 2;
  $('podrow').hidden = $('ahead').hidden = !pod;
  $('playpause').hidden = !music;
  $('musicnote').textContent = '';
  drawPlaying();
  if (mix) startMix(mix);
  else if (pod) startPodcast();
}
function stopMusic(keepMix = false) {
  savePlace();
  saveMixPlace();
  playing = null;
  audio.pause();
  if (keepMix) return;                // the next YouTube video goes in the same player
  run?.mix?.destroy?.();
  if (run) run.mix = null;
  dropSpare();
  $('mix').replaceChildren();
}
/* A phone lets sound start only inside a tap, and a YouTube player takes seconds to load. So the player for the
   chosen music is made ready on the first screen, and the tap that starts the run can start it too. */
let spare = null;      // { id, start, player, ready }
function newMix(id) {
  const box = el('div'), mix = { id, start: mixStart(id), player: null, ready: false };
  const mine = () => run && run.mix === mix.player;
  $('mix').replaceChildren(box);
  ytReady.then(() => {
    if (!box.isConnected) return;
    mix.player = new YT.Player(box, {
      width: '100%', height: '100%', videoId: id,
      playerVars: { playsinline: 1, rel: 0, start: mix.start, origin: location.origin },
      events: {
        onStateChange: e => {
          if (!mine()) return;
          const r = run;
          drawPlaying();
          if (e.data === PLAYING) { r.mixAt = Date.now(); r.mixBad = 0; if (!r.clashes) $('musicnote').textContent = ''; if (r.held) release(); }
          if (e.data === PAUSED && !r.asking && !r.held) {
            if (Date.now() - r.playedAt < 2500) clash(); else holdSoon(() => r.mix?.getPlayerState() === PAUSED);
          }
          if (e.data === ENDED) { forgetPlace(r.mixId); nextVideo(); }
        },
        onReady: () => { mix.ready = true; if (mine() && !run.held && !run.asking) playMix(); },
        onError: () => {
          if (!mine()) return;
          if (++run.mixBad < Math.min(10, videosInAll())) { nextVideo(); return; }     // removed, or not allowed outside YouTube
          $('musicnote').textContent = 'YouTube could not play this music. Choose another.';
        },
      },
    });
    if (run && run.waiting === mix) { run.mix = mix.player; run.waiting = null; }
  });
  return mix;
}
function dropSpare() {
  spare?.player?.destroy?.();
  spare = null;
}
function prepareMix() {
  const id = mixId();
  if (run || (spare && spare.id === id && spare.start === mixStart(id))) return;
  dropSpare();
  $('mix').replaceChildren();
  if (id) spare = newMix(id);
}
function startMix(id) {
  const r = run;
  r.mixAt = 0;
  r.mixId = id;
  r.mixBad = 0;
  if (r.mix?.loadVideoById) {
    r.mix.loadVideoById({ videoId: id, startSeconds: mixStart(id) });
    return;
  }
  r.mix?.destroy?.();
  r.mix = null;
  const mix = spare && spare.id === id && spare.start === mixStart(id) ? spare : (dropSpare(), newMix(id));
  spare = null;
  if (!mix.player) { r.waiting = mix; return; }      // it starts as soon as it is ready
  r.mix = mix.player;
  if (mix.ready) playMix();
}
const mixStart = id => Math.max(0, Math.floor(places[id]?.at || 0) - 5);
function forgetPlace(id) {
  delete places[id];
  store.set('places', places);
}
// Songs start again from the top; anything longer than ten minutes goes on where it stopped.
function saveMixPlace() {
  const m = run?.mix, of = m?.getDuration?.() || 0, at = m?.getCurrentTime?.() || 0;
  if (of < 600 || at < 20) return;
  if (of - at < 20) { forgetPlace(run.mixId); return; }
  places[run.mixId] = { at: Math.floor(at), when: Date.now() };
  const old = Object.keys(places).sort((a, b) => places[a].when - places[b].when);
  if (old.length > 200) delete places[old[0]];
  store.set('places', places);
}
// The next video of the playlist, or the next thing in My music once the playlist is over.
// It stays in the same player, so the phone does not ask for another tap.
function nextVideo() {
  const list = listOf(music);
  saveMixPlace();
  if (list && list.at < list.videos.length - 1) list.at++;
  else {
    if (list) list.at = 0;
    const items = myItems();
    music = items[(items.indexOf(music) + 1) % items.length];
    store.set('music', music);
  }
  store.set('lists', lists);
  run.mixId = mixId();
  run.mix?.loadVideoById?.({ videoId: run.mixId, startSeconds: mixStart(run.mixId) });
  drawPlaying();
}
// The bar's button drives the YouTube player at the bottom of the panel. YouTube needs that player to stay on
// the page at 200 pixels or more, and a phone may want the first tap to be on the player itself.
const mixPlaying = () => [PLAYING, BUFFERING].includes(run?.mix?.getPlayerState?.());
function playMix() {
  const r = run, m = r.mix;
  if (!m?.playVideo) { r.wantMix = true; return; }
  r.wantMix = false;
  if (mixPlaying()) return;
  m.playVideo();
  setTimeout(() => {
    if (run !== r || r.mix !== m || mixPlaying() || r.mixAt) return;
    $('musicnote').textContent = 'Your phone wants the first tap on the music video below. After that, the button here works.';
    $('mix').scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, 2500);
}
/* The run's video and what you listen to pause and play together, whichever of them is touched.
   A pause waits a moment first: at the end of a video YouTube pauses for an instant, and when the phone
   is locked it pauses the video by itself, which should not stop a podcast. */
function hold() {
  const r = run;
  if (!r || r.held || r.asking) return;
  r.held = true;
  r.wantMix = false;
  r.player?.pauseVideo?.();
  r.mix?.pauseVideo?.();
  audio.pause();
  draw();
}
function holdSoon(stillPaused) {
  const r = run;
  if (!r || r.held || r.asking) return;
  setTimeout(() => { if (run === r && !document.hidden && stillPaused()) hold(); }, 250);
}
function release() {
  const r = run;
  r.held = false;
  if (![PLAYING, BUFFERING].includes(r.state)) r.player?.playVideo?.();
  if (youTube()) playMix(); else if (music === 'pod' && playing && audio.paused) audio.play().catch(() => {});
  draw();
}
// Some phones pause one video when another starts. Try once more, then say so.
function clash() {
  run.clashes = (run.clashes || 0) + 1;
  if (run.clashes > 1) $('musicnote').textContent = 'Your phone seems to stop one video when the other plays. Try a podcast, or your own music app.';
  return run.clashes === 1;
}
function drawPlaying() {
  const on = youTube() ? mixPlaying() : !audio.paused;
  $('playpause').classList.toggle('paused', !on);
  $('playpause').setAttribute('aria-label', on ? 'Pause' : 'Play');
  drawMusicName();
}

/* ---------- podcasts ---------- */
// `heard` keeps the place in each episode: { episode, at: seconds, of: seconds, when, done }. `episode` is the chosen one.
let heard = store.get('heard', {});
let shows = store.get('shows', []);
let episode = store.get('episode', null);
let podRate = store.get('podRate', 1);
let playing = null;      // the episode loaded in the player, once its place is found again
if (music === 'pod' && !episode) music = '';

const minutesOf = s => `${Math.max(1, Math.round(s / 60))} min`;
const inProgress = () => Object.values(heard).filter(h => !h.done && h.at > 20).sort((a, b) => b.when - a.when);
function podState(e) {
  const h = heard[e.id];
  if (h?.done) return 'Finished';
  if (h?.at > 20 && h.of) return `${minutesOf(h.of - h.at)} left`;
  return e.mins ? `${e.mins} min` : '';
}
const podNews = () => [podState(episode), episode.show].filter(Boolean).join(' · ');

function savePlace(done = false) {
  if (!playing) return;
  const of = isFinite(audio.duration) ? audio.duration : 0;
  done ||= of > 120 && of - audio.currentTime < 30;     // only the closing credits were left
  heard[playing.id] = { episode: playing, at: done ? 0 : audio.currentTime, of, when: Date.now(), done };
  const all = Object.values(heard);
  if (all.length > 300) delete heard[all.sort((a, b) => a.when - b.when)[0].episode.id];
  store.set('heard', heard);
}
function chooseEpisode(e) {
  if (heard[e.id]?.done) delete heard[e.id];      // chosen again: from the start
  stopMusic();
  episode = e;
  store.set('episode', e);
  setMusic('pod');
}
function startPodcast() {
  const e = episode, h = heard[e.id];
  if (h?.done) { goOn(e); return; }
  audio.src = e.url;
  audio.preservesPitch = true;
  audio.defaultPlaybackRate = audio.playbackRate = podRate;
  const from = Math.max(0, (h?.at || 0) - 5);      // a few seconds back, to pick up the thread
  audio.onloadedmetadata = () => {
    audio.onloadedmetadata = null;
    if (music !== 'pod' || episode !== e) return;
    if (from) audio.currentTime = from;
    playing = e;
  };
  audio.play().catch(() => drawPlaying());
  drawPlaying();
}
// The next newer episode of the same series not heard yet, or else an older one.
function nextOf(episodes, after) {
  const i = episodes.findIndex(e => e.id === after.id);
  return i < 0 ? undefined : [...episodes.slice(0, i).reverse(), ...episodes.slice(i + 1)].find(e => !heard[e.id]?.done);
}
async function goOn(after) {
  const r = run;
  const still = () => run === r && r && music === 'pod' && episode === after;
  let next = null, reached = true;
  if (after.showId) {
    $('musicnote').textContent = 'Finding the next episode…';
    try {
      const { episodes } = await readShow(after.showId);
      next = nextOf(episodes, after);
    } catch { reached = false; }
  }
  if (!still()) return;
  $('musicnote').textContent = next ? '' : reached ? 'This episode is finished. Tap its name to choose another.' : 'Could not find the next episode. Tap the name to choose one.';
  if (!next) { drawPlaying(); return; }
  episode = next;
  store.set('episode', next);
  startPodcast();
}
function skip(seconds) {
  if (!playing) return;
  audio.currentTime = clamp(audio.currentTime + seconds, 0, Math.max(0, (audio.duration || Infinity) - 1));
}
let savedAt = 0;
audio.ontimeupdate = () => {
  if (!playing || Date.now() - savedAt < 5000) return;
  savedAt = Date.now();
  savePlace();
  drawMusicName();
};
addEventListener('pagehide', () => { savePlace(); saveMixPlace(); });

/* ---------- the Listen sheet ---------- */
let podAsk = 0;
function openListen() {
  $('mixlink').value = '';
  drawMusicChoices();
  $('podterm').value = '';
  showTab(music === 'pod' ? 'pod' : store.get('tab', 'music'));
  drawPodcasts();
  if (!$('listening').open) $('listening').showModal();
}
function showTab(name) {
  store.set('tab', name);
  for (const [tab, pane] of [['music', 'musicpane'], ['pod', 'podpane']]) {
    $('tab' + tab).setAttribute('aria-selected', tab === name);
    $(pane).hidden = tab !== name;
  }
}
function cover(src, shape = '') {
  const box = el('span', { className: `cover ${shape}` });
  if (src) {
    const img = el('img', { alt: '', loading: 'lazy', src });
    img.onerror = () => img.remove();
    box.append(img);
  }
  return box;
}
function episodeRow(e, inShow) {
  const day = inShow && e.date && new Date(e.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const b = el('button', { type: 'button', className: 'pick' }, ...(inShow ? [] : [cover(e.art)]), el('span', {},
    el('b', { textContent: e.title }), el('small', { textContent: [podState(e), inShow ? day : e.show].filter(Boolean).join(' · ') })));
  b.setAttribute('aria-pressed', music === 'pod' && episode.id === e.id);
  b.onclick = () => { chooseEpisode(e); $('listening').close(); };
  return b;
}
function showRow(s) {
  const b = el('button', { type: 'button', className: 'pick' }, cover(s.art), el('span', {}, el('b', { textContent: s.name }), el('small', { textContent: s.by })));
  b.onclick = () => openShow(s.id);
  return b;
}
const group = (label, rows) => rows.length ? [el('h3', { textContent: label }), ...rows] : [];
function drawPodcasts() {
  podAsk++;
  $('podnote').textContent = '';
  const title = run?.video.title || '';
  const here = SUGGESTED.filter(e => e.about?.test(title));
  $('podlist').replaceChildren(
    ...group('Continue listening', inProgress().slice(0, 4).map(h => episodeRow(h.episode))),
    ...group('About this place', here.map(e => episodeRow(e))),
    ...group('My podcasts', shows.map(showRow)),
    ...group('Suggested', SUGGESTED.filter(e => !here.includes(e)).map(e => episodeRow(e))),
  );
}
const podProblem = () => navigator.onLine === false ? 'You are offline.' : 'Podcast search is not answering. Try again in a minute.';
async function openShow(id, episodeId) {
  const ask = ++podAsk;
  $('podnote').textContent = 'Loading…';
  let found;
  try { found = await readShow(id); } catch { if (ask === podAsk) $('podnote').textContent = podProblem(); return; }
  if (ask !== podAsk) return;
  const { show, episodes } = found;
  $('podnote').textContent = !show ? 'This podcast was not found.' : episodes.length ? '' : 'This podcast has no episodes to play here.';
  if (!show) return;
  const add = el('button', { type: 'button', className: 'add' });
  const drawAdd = () => {
    const mine = shows.some(s => s.id === show.id);
    add.textContent = mine ? 'Added' : 'Add';
    add.setAttribute('aria-pressed', mine);
    add.setAttribute('aria-label', mine ? 'Remove from my podcasts' : 'Add to my podcasts');
  };
  add.onclick = () => {
    shows = shows.some(s => s.id === show.id) ? shows.filter(s => s.id !== show.id) : [show, ...shows];
    store.set('shows', shows);
    drawAdd();
  };
  drawAdd();
  const back = el('button', { type: 'button', className: 'all', textContent: '‹ All podcasts' });
  back.onclick = () => { $('podterm').value = ''; drawPodcasts(); };
  const playNow = (e, label, className) => {
    const b = el('button', { type: 'button', className, textContent: label });
    b.onclick = () => { chooseEpisode(e); $('listening').close(); };
    return b;
  };
  const last = Object.values(heard).filter(h => h.episode.showId === show.id).sort((a, b) => b.when - a.when)[0];
  const next = episode?.showId === show.id && !heard[episode.id]?.done ? episode : last && (last.done ? nextOf(episodes, last.episode) : last.episode);
  const starters = next ? [playNow(next, `Continue: ${next.title}`, 'main goon')] : episodes.length ? [
    playNow(episodes[0], 'Play the newest', 'main goon'),
    ...(episodes.length > 1 ? [playNow(episodes.at(-1), episodes.length < 200 ? 'Start from the first episode' : 'Start from the oldest one here', 'goon')] : []),
  ] : [];
  const linked = episodes.filter(e => e.id === episodeId);
  $('podlist').replaceChildren(back,
    el('div', { className: 'show' }, cover(show.art), el('span', {}, el('b', { textContent: show.name }), el('small', { textContent: show.by })), add),
    ...group('From your link', linked.map(e => episodeRow(e, true))),
    ...starters,
    ...(episodes.length ? fewRows('Newest episodes', episodes.slice(0, 5).map(e => episodeRow(e, true)), episodes.map(e => episodeRow(e, true)), 'episodes') : []));
  $('listening').scrollTop = 0;
}
async function searchPodcasts(text) {
  if (!text) { drawPodcasts(); return; }
  const link = readLink(text);
  if (link && (videoId(text) || listLink(text))) { showTab('music'); searchMusic(text); return; }
  if (link?.showId) { openShow(link.showId, link.episodeId); return; }
  if (link?.episode) { podAsk++; $('podnote').textContent = ''; $('podlist').replaceChildren(...group('From your link', [episodeRow(link.episode)])); return; }
  if (link) { podAsk++; $('podnote').textContent = 'That link can’t be played here. Search the podcast’s name instead, or paste its Apple Podcasts link.'; return; }
  const ask = ++podAsk;
  $('podnote').textContent = 'Searching…';
  let found;
  try { found = await findPodcasts(text); } catch { if (ask === podAsk) $('podnote').textContent = podProblem(); return; }
  if (ask !== podAsk) return;
  $('podnote').textContent = found.shows.length + found.episodes.length ? '' : `Nothing found for “${text}”.`;
  $('podlist').replaceChildren(...group('Podcasts', found.shows.map(showRow)), ...group('Episodes', found.episodes.map(e => episodeRow(e))));
}
$('choose').onclick = openListen;
$('closelisten').onclick = () => $('listening').close();
$('tabmusic').onclick = () => showTab('music');
$('tabpod').onclick = () => showTab('pod');
$('podsearch').onsubmit = e => { e.preventDefault(); $('podterm').blur(); searchPodcasts($('podterm').value.trim()); };
$('podterm').oninput = () => { if (!$('podterm').value) drawPodcasts(); };
$('ahead').onclick = () => skip(30);
$('back15').onclick = () => skip(-15);
$('podrate').value = podRate;
$('podrate').onchange = e => { podRate = +e.target.value; store.set('podRate', podRate); if (music === 'pod') audio.defaultPlaybackRate = audio.playbackRate = podRate; };

audio.onplay = () => { drawPlaying(); if (run?.held) release(); };
audio.onpause = () => { savePlace(); drawPlaying(); if (music === 'pod' && playing) holdSoon(() => playing && audio.paused && !audio.ended); };
audio.onended = () => {
  if (!run) return;
  if (!playing) return;
  savePlace(true);
  const ended = playing;
  playing = null;
  goOn(ended);
};
audio.onerror = () => {
  if (!run || music !== 'pod') return;
  savePlace();
  playing = null;
  audio.pause();
  $('musicnote').textContent = 'This episode could not load. Press play to try again, or choose another.';
  drawPlaying();
};
$('playpause').onclick = () => {
  if (youTube() ? mixPlaying() : !audio.paused) { hold(); return; }
  if (music === 'pod' && !playing) { $('musicnote').textContent = ''; if (heard[episode.id]?.done) delete heard[episode.id]; startPodcast(); }
  release();
};
$('next').onclick = nextVideo;
function addMix({ id, title, mins = 0 }) {
  const known = myMusic.some(m => m.id === id);
  if (!known) {
    myMusic = [{ id, title, mins }, ...myMusic];
    store.set('myMusic', myMusic);
    keepOrder();
  }
  setMusic('yt:' + id);
  nameMusic();
}
async function nameMusic() {
  for (const m of myMusic.filter(x => !x.title)) {
    const title = await titleOf('watch?v=' + m.id).catch(() => '');
    myMusic = myMusic.map(x => x.id === m.id && title ? { ...x, title } : x);
  }
  store.set('myMusic', myMusic);
  drawMusicName();
}
nameMusic();
$('musicsearch').onsubmit = e => { e.preventDefault(); $('mixlink').blur(); searchMusic($('mixlink').value.trim()); };
$('mixlink').oninput = () => { if (!$('mixlink').value) drawMusicChoices(); };
$('musickey').onclick = () => { $('listening').close(); $('settings').showModal(); };
drawMusicName();
const round = (n, step) => Math.round(n / step) * step;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

// `from` is a saved run to go on with: same totals, same place in the video.
function startRun(video, from, program = from?.program || '') {
  const r = run = {
    video, at: from?.at || Date.now(), savedAt: 0, kmh: store.get('kmh', 8), seconds: from?.seconds || 0, km: from?.km || 0,
    pos: from?.pos || 0, of: from?.of || 0, asking: false, held: false, last: 0, state: -1, started: false,
    filmed: filmedAt(video), goal: from ? from.goal : readGoal(),
    player: null, stepsOnly: false, timer: 0, lock: null, asked: 0, sent: 0, sentAt: 0, stalls: 0, stalled: 0,
    quality: '', program, bad: 0,
    mix: null, waiting: null, mixAt: 0, wantMix: false, playedAt: 0, clashes: 0,
  };
  if (RUNS.includes(video)) store.set('last', video.id);
  navigator.storage?.persist?.();     // asks the browser to keep what we save
  for (const id of Object.values(PAGES)) if ($(id).open) $(id).close();
  $('menu').hidden = $('programpage').hidden = $('library').hidden = true;
  $('run').hidden = false;
  clearOfCutout(true);
  setLarge(false);
  $('panel').scrollTop = $('run').scrollTop = 0;
  $('stage').replaceChildren(el('div', { id: 'player' }));
  scrollTo(0, 0);
  draw();
  drawProgramLine();
  $('hint').textContent = 'If the video does not start by itself, press play on it.';
  startMusic();          // inside the tap, or iPhones refuse to start the sound
  keepAwake();
  ytReady.then(() => {
    if (run !== r) return;
    r.player = new YT.Player('player', {
      width: '100%', height: '100%', videoId: video.id,
      playerVars: { playsinline: 1, rel: 0, fs: 1, iv_load_policy: 3, autoplay: 1, start: Math.max(0, Math.floor(r.pos) - 3), mute: soundOn ? 0 : 1, origin: location.origin },
      events: {
        onReady: () => { if (run === r) { applySound(); applyRate(); } },
        onStateChange: e => { if (run === r) onState(e.data); },
        onPlaybackRateChange: () => { if (run === r) draw(); },
        onPlaybackQualityChange: e => { if (run === r) { r.quality = QUALITY[e.data] || ''; draw(); } },
        onError: e => { if (run === r) onPlayerError(e.data); },
      },
    });
    fitVideo();
  });
  r.timer = setInterval(tick, 500);
}

function onState(state) {
  if (state === BUFFERING && run.started && run.state === PLAYING) run.stalls++;
  run.state = state;
  if (state === PAUSED && !run.asking && !run.held) {
    if (Date.now() - run.mixAt < 2500 && clash()) run.player.playVideo(); else holdSoon(() => run.state === PAUSED);
  }
  if (state === PLAYING) {
    run.bad = 0;
    learnLength();
    run.playedAt = Date.now();
    const first = !run.started;
    run.started = true;
    if (run.held) release(); else if (first && youTube()) playMix();
    applyRate();
  }
  if (state === ENDED) {
    const p = programOf(run.program), next = p && !run.asking ? markDone(p, run.video.id) : -1;
    if (next >= 0) nextInProgram(next); else askEnd(true);
  }
}

// A playlist does not tell how long its videos are, so a program learns it here.
function learnLength() {
  const p = programOf(run.program), v = p?.videos.find(x => x.id === run.video.id), mins = Math.round((run.player?.getDuration?.() || 0) / 60);
  if (!v || !mins || v.mins) return;
  v.mins = mins;
  saveProgram();
}
function onPlayerError(code) {
  const p = programOf(run.program), i = p ? p.videos.findIndex(v => v.id === run.video.id) : -1;
  if (i >= 0 && p.videos.length > 1 && ++run.bad < Math.min(6, p.videos.length)) {      // one of a program's videos cannot play here: go on with the next
    const next = following(p, i);
    nextInProgram(next < 0 || next === i ? (i + 1) % p.videos.length : next);
    return;
  }
  const why = { 100: 'This video was removed.', 101: 'The owner does not allow this video outside YouTube.', 150: 'The owner does not allow this video outside YouTube.' }[code] || `YouTube could not play this video (error ${code}).`;
  leave();
  $('note').textContent = `${why} Pick another one.`;
  scrollTo(0, 0);
}

function tick() {
  const now = Date.now(), dt = Math.min((now - run.last) / 1000, 5);
  run.last = now;
  if (run.started && (run.state === PLAYING || run.state === BUFFERING)) {
    run.seconds += dt;
    run.km += run.kmh * dt / 3600;
    if (run.state === BUFFERING) run.stalled += dt;
    if (now - run.savedAt > 10000) { run.savedAt = now; saveRun(); saveMixPlace(); }
  }
  draw();
}

const running = () => !run.held && [PLAYING, BUFFERING].includes(run.state);
// Drawn twice a second beside a playing video, so only what changed is touched.
const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
function draw() {
  const u = units === 'mi' ? 'mi' : 'km';
  put('speed', toUser(run.kmh).toFixed(1));
  put('unit', units === 'mi' ? 'mph' : 'km/h');
  put('time', clock(run.seconds));
  put('dist', `${toUser(run.km).toFixed(2)} ${u}`);
  if (run.held) put('hint', 'Paused. Play either one to go on.');
  else if (run.started) {
    const g = run.goal, left = g && (g.km ? g.km - run.km : g.minutes * 60 - run.seconds);
    put('hint', !g ? '' : left <= 0 ? `${g.label} done. Keep going, or press End.` : g.km ? `${toUser(left).toFixed(2)} ${u} to go` : `${clock(left)} to go`);
  }
  const g = run.goal;
  $('bar').hidden = !g;
  const far = g && `${Math.round(clamp((g.km ? run.km / g.km : run.seconds / 60 / g.minutes) * 100, 0, 100))}%`;
  if (g && $('bar').firstElementChild.style.width !== far) $('bar').firstElementChild.style.width = far;
  put('ratename', run.quality ? `Video · ${run.quality}` : 'Video');
  const rate = run.player?.getPlaybackRate?.() || 1;
  put('stripQuality', run.quality);
  $('stripQuality').classList.toggle('high', parseInt(run.quality, 10) >= 720 || run.quality === '4K');
  for (const id of ['Time', 'Dist', 'Speed']) put('strip' + id, $(id.toLowerCase()).textContent);
  $('stripPlay').classList.toggle('paused', !running());
  $('stripPlay').setAttribute('aria-label', running() ? 'Pause' : 'Play');
  put('rate', `${+rate.toFixed(2)}×`);
}

/* ---------- programs: your own lists of running videos, run one after another ---------- */
// { id, name, lists: YouTube playlists it was read from, videos: [{ id, title, … }], at: the next one to run, done: { <video id>: when } }
let programs = store.get('programs', []);
let progAsk = 0, openId = '';
const saveProgram = () => store.set('programs', programs);
const programOf = id => programs.find(p => p.id === id);
const known = v => RUNS.find(x => x.id === v.id) || v;
const slim = ({ id, title = '', channel = '', kind = 'run', mins = 0, km = 0, frame, def }) => ({ id, title, channel, kind, mins, km, frame, def });
function programNames(p) {
  const bare = t => t.replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u2640\u2642]/gu, '').replace(/\s+/g, ' ').trim().replace(/(.{4,}?)\s*\|[^|]*#\d+$/, '$1');      // without the series and its number
  return videoNames({ videos: p.videos.map(v => ({ title: bare(known(v).title) })) });
}
const nameIn = (p, i) => programNames(p)[i];
const doneIn = p => p.videos.filter(v => p.done[v.id]).length;
// The video to go on with after number i: the next one not run yet, then any that was skipped. -1 once all are done.
function following(p, i) {
  for (let n = 1; n <= p.videos.length; n++) { const j = (i + n) % p.videos.length; if (!p.done[p.videos[j].id]) return j; }
  return -1;
}
function markDone(p, id) {
  const i = p.videos.findIndex(v => v.id === id);
  if (i < 0) return -1;
  p.done[id] = Date.now();
  const next = following(p, i);
  p.at = Math.max(0, next);
  saveProgram();
  return next;
}
const waitingIn = p => runs.find(x => x.paused && x.program === p.id && x.video.id === p.videos[p.at]?.id);
function runProgram(p, i = p.at) {
  if (!p.videos.length) { openProgram(p); return; }
  if (doneIn(p) === p.videos.length && i === p.at) p.done = {};       // all done: once more from the top
  p.at = i;
  saveProgram();
  if ($('programs').open) $('programs').close();
  const v = p.videos[i];
  startRun({ place: '', ...known(v), title: known(v).title || v.title }, waitingIn(p), p.id);
}
function nextInProgram(i) {
  const r = run, p = programOf(r.program);
  p.at = i;
  saveProgram();
  const v = known(p.videos[i]);
  Object.assign(r, { video: { place: '', ...v }, filmed: filmedAt(v), pos: 0, of: 0, sent: 0, stepsOnly: false, quality: '' });
  r.player?.loadVideoById?.({ videoId: v.id, startSeconds: 0 });
  drawProgramLine();
  saveRun();
}
function drawProgramLine() {
  const p = run && programOf(run.program);
  $('progline').hidden = !p;
  if (!p) return;
  const i = p.videos.findIndex(v => v.id === run.video.id);
  $('progname').textContent = nameIn(p, i) || run.video.title;
  $('progat').textContent = `${p.name} · ${i + 1} of ${p.videos.length}`;
  $('prognext').hidden = p.videos.length < 2;
}
$('prognext').onclick = () => {
  const p = programOf(run.program), i = p.videos.findIndex(v => v.id === run.video.id), next = following(p, i);
  nextInProgram(next < 0 || next === i ? (i + 1) % p.videos.length : next);
};

// On the first screen
const PLAY = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 6v12l10-6z"/></svg>';
function drawPrograms() {
  const cards = programs.map(p => {
    const v = p.videos[p.at], n = doneIn(p), all = p.videos.length, x = waitingIn(p), left = x && videoLeft(x), far = el('i');
    far.style.width = `${all ? n / all * 100 : 0}%`;
    const over = all && n === all;
    const go = el('button', { type: 'button', className: 'resume' }, ...(v ? [picture(known(v), true)] : []),
      el('span', { className: 'words' }, el('b', { textContent: p.name }),
        el('small', { textContent: !all ? 'No videos yet' : over ? `All ${all} done` : `${p.at + 1} of ${all} · ${left ? `${minutesOf(left)} left` : nameIn(p, p.at)}` })),
      el('span', { className: 'start', textContent: !all ? 'Add' : over ? 'Run again' : n || x ? 'Continue' : 'Start' }), far);
    go.onclick = () => runProgram(p);
    const see = el('button', { type: 'button', className: 'markdone', textContent: 'Videos' });
    see.setAttribute('aria-label', `Videos in ${p.name}`);
    see.onclick = () => openPrograms(p);
    return el('li', {}, go, see);
  });
  const empty = el('button', { type: 'button', className: 'firstprogram' }, el('span', { className: 'plus', innerHTML: PLUS }),
    el('span', {}, el('b', { textContent: 'Make your own program' }), el('small', { textContent: 'From a YouTube playlist, or videos you pick' })));
  empty.onclick = () => openPrograms();
  $('myprograms').replaceChildren(...(programs.length ? [el('ul', {}, ...cards)] : [empty]));
  $('newprogram').hidden = !programs.length;
}
const PLUS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>';
function plusButton(v) {
  const b = el('button', { type: 'button', className: 'plus', innerHTML: PLUS });
  b.setAttribute('aria-label', `Add ${v.title} to a program`);
  b.onclick = () => openPrograms(null, v);
  return b;
}

// The sheet: a program's videos, a new program, or the program a picked video goes to
let picked = null;
function openPrograms(p = null, video = null) {
  picked = video;
  $('proglink').value = '';
  $('prognote').textContent = '';
  if (p) openProgram(p); else newProgram();
  if (!$('programs').open) $('programs').showModal();
}
function newProgram() {
  progAsk++;
  openId = '';
  $('progtitle').textContent = picked ? 'Add to a program' : 'New program';
  $('progadd').hidden = !!picked;
  $('proglink').placeholder = 'Paste a playlist or video link';
  const name = el('input', { type: 'text', placeholder: 'Name, like “Half marathon”', autocomplete: 'off', maxLength: 60 });
  name.setAttribute('aria-label', 'Name of the new program');
  const form = el('form', { className: 'named' }, name, el('button', { textContent: 'Create' }));
  form.onsubmit = e => {
    e.preventDefault();
    const p = makeProgram(name.value.trim() || `Program ${programs.length + 1}`);
    if (picked) putIn(p, picked); else openProgram(p);
  };
  $('proglist').replaceChildren(
    ...(picked ? [el('div', { className: 'show' }, el('span', { className: 'cover wide' }, picture(picked)), el('span', {}, el('b', { textContent: picked.title }), el('small', { textContent: about(picked) })))] : []),
    ...(picked ? group('My programs', programs.map(p => {
      const has = p.videos.some(v => v.id === picked.id);
      const b = el('button', { type: 'button', className: 'pick' }, el('span', {}, el('b', { textContent: p.name }), el('small', { textContent: has ? 'Already in it' : videosIn(p) })), el('span', { className: 'get', textContent: has ? '✓' : 'Add' }));
      b.disabled = has;
      b.onclick = () => putIn(p, picked);
      return b;
    })) : []),
    ...group(picked ? 'New program' : 'Or start empty and add videos one by one', [form]));
}
const videosIn = p => `${p.videos.length} video${p.videos.length === 1 ? '' : 's'}`;
function makeProgram(name) {
  const p = { id: Date.now().toString(36), name, lists: [], videos: [], at: 0, done: {} };
  programs = [p, ...programs];
  saveProgram();
  return p;
}
function putIn(p, v) {
  if (!p.videos.some(x => x.id === v.id)) {
    const over = p.videos.length && doneIn(p) === p.videos.length;
    p.videos.push(slim(v));
    if (over) p.at = p.videos.length - 1;
    saveProgram();
  }
  picked = null;
  openProgram(p);
  $('prognote').textContent = `Added to ${p.name}.`;
}
function openProgram(p) {
  const ask = ++progAsk;
  openId = p.id;
  picked = null;
  $('progtitle').textContent = 'Program';
  $('progadd').hidden = false;
  $('proglink').placeholder = 'Add a video or playlist link';
  const name = el('input', { type: 'text', className: 'progtitle', value: p.name, maxLength: 60, autocomplete: 'off' });
  name.setAttribute('aria-label', 'Name of the program');
  name.onchange = () => { p.name = name.value.trim() || p.name; name.value = p.name; saveProgram(); };
  const names = programNames(p), n = doneIn(p), all = p.videos.length, over = all && n === all, x = waitingIn(p);
  const go = el('button', { type: 'button', className: 'goon main', textContent: over ? 'Run again from the start' : x ? `Continue video ${p.at + 1}, ${minutesOf(videoLeft(x))} left` : n ? `Continue with video ${p.at + 1}` : 'Start' });
  go.onclick = () => runProgram(p);
  const mins = p.videos.reduce((t, v) => t + (known(v).mins || 0), 0), timed = all && p.videos.every(v => known(v).mins);
  const note = i => { const v = known(p.videos[i]), m = v.mins ? `${v.mins} min · ${v.km ? '' : 'about '}${dist(lengthKm(v))}` : ''; return [p.done[v.id] ? '✓ Done' : i === p.at ? 'Next' : '', m].filter(Boolean).join(' · ') || `Video ${i + 1}`; };
  const sortable = all > 1 && all <= 30;
  const rows = p.videos.map((v, i) => {
    const pick = el('button', { type: 'button', className: 'pick' }, cover(still(v.id), 'wide'), el('span', {}, el('b', { textContent: names[i] }), el('small', { textContent: note(i) })));
    pick.setAttribute('aria-pressed', i === p.at && !over);
    pick.onclick = () => runProgram(p, p.videos.indexOf(v));
    const gone = () => {
      const now = p.videos[p.at];
      p.videos = p.videos.filter(y => y !== v);
      delete p.done[v.id];
      const j = p.videos.indexOf(now);
      p.at = j >= 0 ? j : Math.max(0, following(p, Math.min(p.at, p.videos.length) - 1));
      saveProgram();
      openProgram(p);
    };
    const handle = sortable && dragHandle(names[i]);
    const row = swipeRow(pick, [['delete', 'Remove', gone]], names[i], ...(handle ? [handle] : []));
    if (handle) {
      row.dataset.value = v.id;
      draggable(row, handle, () => {
        const now = p.videos[p.at], ids = [...$('proglist').querySelectorAll('[data-value]')].map(r => r.dataset.value);
        p.videos.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        p.at = p.done[now.id] ? p.videos.indexOf(now) : Math.max(0, p.videos.findIndex(y => !p.done[y.id]));
        saveProgram();
        openProgram(p);
      });
    }
    return row;
  });
  const remove = el('button', { type: 'button', className: 'goon', textContent: 'Delete this program' });
  remove.onclick = () => {
    if (!remove.dataset.sure) { remove.dataset.sure = 1; remove.textContent = 'Tap again to delete it'; return; }
    programs = programs.filter(y => y !== p);
    saveProgram();
    $('programs').close();
  };
  const few = sortable || all < 8 ? rows : rows.slice(p.at, p.at + 6);
  const facts = [all ? `${n} of ${all} done` : 'No videos yet', timed && `${mins < 100 ? `${mins} min` : `${Math.round(mins / 60)} h`} in all`].filter(Boolean).join(' · ');
  const fresh = el('button', { type: 'button', className: 'goon', textContent: 'Look for new videos in the playlist' });
  fresh.onclick = () => addPlaylist(p.lists, p);
  $('proglist').replaceChildren(name, el('p', { className: 'credit', textContent: facts }), ...(all ? [go] : []),
    ...(few.length < all ? fewRows('Up next', few, rows, 'videos') : group('Videos', rows)),
    el('p', { className: 'credit', textContent: all ? `They run one after another. Tap one to run it now, swipe left to remove it${sortable ? ', drag the lines to change the order' : ''}.` : 'Paste links above, or tap + on any video in the app.' }),
    ...(p.lists.length ? [fresh] : []), remove);
  $('programs').scrollTop = 0;
  fillIn(p, ask, () => {
    const now = programNames(p);
    rows.forEach((row, i) => { row.querySelector('b').textContent = now[i]; row.querySelector('small').textContent = note(i); });
  });
}
/* A playlist only gives the ids. With a search key YouTube tells titles and lengths fifty at a time; without one,
   titles come one by one, and the length is learned when the video is run. Either way it happens once. */
async function fillIn(p, ask, draw) {
  const open = () => ask === progAsk && $('programs').open;
  await Promise.resolve();
  if (store.get('key', '')) {
    const want = p.videos.filter(v => !known(v).mins && !v.asked);
    try {
      for (let i = 0; i < want.length; i += 50) {
        const part = want.slice(i, i + 50), info = await yt('videos', { part: 'snippet,contentDetails', id: part.map(v => v.id).join() });
        for (const y of info.items || []) Object.assign(part.find(v => v.id === y.id) || {}, { title: decode(y.snippet.title), channel: decode(y.snippet.channelTitle), mins: minutes(y.contentDetails.duration), def: heights(y) });
        for (const v of part) v.asked = 1;
        saveProgram();
        if (open()) draw();
      }
    } catch { /* no searches left today, or a wrong key: titles still come below */ }
  }
  const missing = p.videos.filter(v => !known(v).title).sort((a, b) => Math.abs(p.videos.indexOf(a) - p.at) - Math.abs(p.videos.indexOf(b) - p.at));
  if (!missing.length) return;
  await Promise.all([1, 2, 3, 4, 5].map(async () => {
    while (missing.length && open()) {
      const v = missing.shift();
      v.title = await titleOf('watch?v=' + v.id).catch(() => '');
      if (open()) draw();
    }
  }));
  saveProgram();
}
async function addPlaylist(ids, p) {
  const ask = ++progAsk;
  $('prognote').textContent = 'Reading the playlist…';
  let found = [], title = '';
  const box = el('div', { className: 'reading' });
  $('proglist').replaceChildren(box);
  try {
    for (const id of ids) found.push(...await readList(id, box));
    title = await titleOf('playlist?list=' + ids[0]).catch(() => '');
  } catch { found = []; }
  if (ask !== progAsk) return;
  if (!found.length) {
    if (p) openProgram(p); else newProgram();
    $('prognote').textContent = 'YouTube did not open this playlist. It has to be Public or Unlisted, not Private.';
    return;
  }
  p ||= makeProgram(title || 'YouTube playlist');
  const over = p.videos.length && doneIn(p) === p.videos.length, before = p.videos.length;
  for (const id of new Set(found)) if (!p.videos.some(v => v.id === id)) p.videos.push(slim(RUNS.find(v => v.id === id) || { id }));
  if (over && p.videos.length > before) p.at = before;
  p.lists = [...new Set([...p.lists, ...ids])];
  saveProgram();
  openProgram(p);
  const more = p.videos.length - before;
  $('prognote').textContent = more ? `Added ${more} video${more === 1 ? '' : 's'}.` : 'No new videos.';
}
$('progadd').onsubmit = async e => {
  e.preventDefault();
  const text = $('proglink').value.trim(), id = videoId(text), list = listLink(text);
  let p = programOf(openId);
  if (!id && !list) { $('prognote').textContent = 'That is not a YouTube video or playlist link. In YouTube, use Share, then Copy link.'; return; }
  $('proglink').value = '';
  $('proglink').blur();
  if (list) { addPlaylist([list], p); return; }
  if (!p) p = makeProgram(`Program ${programs.length + 1}`);
  putIn(p, RUNS.find(v => v.id === id) || { id });
};
$('closeprograms').onclick = () => $('programs').close();
$('programs').onclick = e => { if (e.target === $('programs')) $('programs').close(); };
$('programs').addEventListener('close', () => { progAsk++; if (!run) drawPrograms(); });
$('newprogram').onclick = () => openPrograms();

/* ---------- my runs ---------- */
let runs = store.get('runs', []);
// Newest first: { at: when it started, day: when it was last run, seconds, km, pos and of: place in the video and its length, goal, paused, video }.
// A run marked "Finish later" is `paused`; those are offered again on the first screen.
function saveRun(paused = true) {     // until Done is pressed, so a closed app or an empty battery does not lose the run
  const r = run;
  if (!r || r.seconds < 5) return;
  if (r.started) {
    r.pos = r.player?.getCurrentTime?.() || r.pos;
    r.of = r.player?.getDuration?.() || r.of;
  }
  const { id, channel, kind, mins, km, frame, place } = r.video;
  const title = r.video.title || r.player?.getVideoData?.().title || 'YouTube video';
  const entry = {
    at: r.at, day: Date.now(), seconds: Math.round(r.seconds), km: +r.km.toFixed(3), pos: Math.floor(r.pos), of: Math.floor(r.of),
    goal: r.goal, paused, program: r.program || undefined, video: { id, title, channel, kind, mins, km, frame, place },
  };
  runs = [entry, ...runs.filter(x => x.at !== r.at)];
  store.set('runs', runs);
}
const ranOn = x => x.day || x.at;
const videoLeft = x => x.pos && x.of ? x.of - x.pos : 0;      // seconds
const videoOf = x => RUNS.find(v => v.id === x.video.id) || x.video;
const ran = x => `${toUser(x.km).toFixed(2)} ${units === 'mi' ? 'mi' : 'km'} · ${clock(x.seconds)}`;
function setPaused(x, paused) {
  x.paused = paused;
  store.set('runs', runs);
}
// Runs saved before "Finish later" existed have no place in the video. Work it out from the distance, and offer the latest one.
const older = runs.filter(x => !x.day);
for (const x of older) {
  const v = videoOf(x);
  x.day = x.at;
  x.of = (v.mins || 0) * 60;
  x.pos = Math.min(x.of, Math.round(x.km / filmedAt(v) * 3600));
}
if (older.length) {
  const latest = older.find(x => x.seconds >= 60);
  if (latest && latest === runs.find(x => x.seconds >= 60) && videoLeft(latest) > 60) latest.paused = true;
  store.set('runs', runs);
}
function drawUnfinished() {
  const list = runs.filter(x => x.paused);
  $('unfinished').hidden = !list.length;
  $('unfinished').replaceChildren(el('h2', { textContent: 'Finish your run' }), el('ul', { className: 'row' }, ...list.map(x => {
    const far = el('i'), left = videoLeft(x);
    far.style.width = `${x.of ? clamp(x.pos / x.of * 100, 2, 100) : 0}%`;
    const go = el('button', { type: 'button', className: 'resume' }, picture(x.video, true),
      el('span', { className: 'words' }, el('b', { textContent: x.video.title }), el('small', { textContent: left ? `${minutesOf(left)} left` : ran(x) })),
      el('span', { className: 'start', textContent: 'Resume' }), far);
    go.onclick = () => startRun(videoOf(x), x);
    const done = el('button', { type: 'button', className: 'markdone', textContent: 'Done' });
    done.setAttribute('aria-label', `Mark ${x.video.title} as done`);
    done.onclick = () => { setPaused(x, false); drawHome(); };
    return el('li', {}, go, done);
  })));
}
function drawRuns() {
  const sum = list => [`${toUser(list.reduce((n, x) => n + x.km, 0)).toFixed(1)} ${units === 'mi' ? 'mi' : 'km'}`, `${list.length} ${list.length === 1 ? 'run' : 'runs'}`];
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const month = new Date(now.getFullYear(), now.getMonth(), 1);
  const total = (label, since) => {
    const [far, many] = sum(runs.filter(x => ranOn(x) >= since));
    return el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: far }), el('dd', { className: 'many', textContent: many }));
  };
  $('totals').replaceChildren(total('This week', +monday), total('This month', +month), total('All', 0));
  const waiting = runs.filter(x => x.paused), done = runs.filter(x => !x.paused);
  $('runlist').replaceChildren(
    ...group('To finish', waiting.map(runRow)),
    ...group('Done', done.map(runRow)),
    el('p', { className: 'credit', textContent: runs.length ? 'Swipe a run to the left to move or delete it.' : 'Your runs will be listed here after your first one.' }),
  );
}
function dayName(when) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const days = Math.ceil((midnight - when) / 864e5);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(when).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
function runRow(x) {
  const day = dayName(ranOn(x)), left = videoLeft(x), far = el('i');
  far.style.width = `${x.of ? clamp(x.pos / x.of * 100, 2, 100) : 0}%`;
  const open = el('button', { type: 'button', className: 'pick' },
    el('span', { className: 'cover wide' }, picture(x.video), ...(x.paused ? [far] : [])),
    el('span', {}, el('b', { textContent: x.video.title }), el('small', { textContent: `${day} · ${ran(x)}` }),
      ...(x.paused && left ? [el('small', { className: 'left', textContent: `${minutesOf(left)} left` })] : [])),
    el('span', { className: x.paused ? 'go' : 'go again', innerHTML: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 6v12l10-6z"/></svg>' }));
  open.setAttribute('aria-label', `${x.paused ? 'Resume' : 'Run again:'} ${x.video.title}, ${day}`);
  open.onclick = () => { $('history').close(); startRun(videoOf(x), x.paused ? x : undefined); };
  const then = act => () => { act(); drawRuns(); };
  return swipeRow(open, [
    ...(x.paused ? [['toDone', 'Done', then(() => setPaused(x, false))]] : left > 60 ? [['toLater', 'Finish later', then(() => setPaused(x, true))]] : []),
    ['delete', 'Delete', then(() => { runs = runs.filter(y => y !== x); store.set('runs', runs); })],
  ], x.video.title);
}

/* ---------- the menu at the bottom: Home, Programs, Listen, My runs ---------- */
// Listen and My runs are sheets; opened from the menu they fill the screen above it. During a run, Listen is a sheet again.
let tab = 'home';
const PAGES = { listen: 'listening', runs: 'history' };
function goTab(name) {
  const again = tab === name;
  tab = name;
  for (const b of $('menu').children) if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  for (const [page, id] of Object.entries(PAGES)) if (page !== name && $(id).open) $(id).close();
  $('library').hidden = name !== 'home';
  $('programpage').hidden = name !== 'programs';
  if (name === 'home') { if (again && !$('found').hidden) $('clear').click(); else drawList(); }
  if (name === 'programs') drawPrograms();
  if (name === 'runs') drawRuns();
  const page = $(PAGES[name] || '');
  if (page && !page.open) { page.classList.add('page'); page.show(); }
  if (name === 'listen') openListen();
  if (page) page.scrollTop = 0; else scrollTo(0, 0);
}
for (const b of $('menu').children) b.onclick = () => goTab(b.dataset.tab);
for (const [name, id] of Object.entries(PAGES)) $(id).addEventListener('close', () => {
  if ($(id).open) return;
  $(id).classList.remove('page');
  if (!run && tab === name && !$('settings').open) goTab(name);      // choosing something closes the sheet, but a page stays
});
addEventListener('pagehide', saveRun);
document.addEventListener('visibilitychange', () => { if (document.hidden) { saveRun(); savePlace(); saveMixPlace(); } });

/* ---------- backup ---------- */
const COPIED = /^(units|kmh|filmed\.[\w-]+|last|music|ownMix|myMusic|order|lists|places|programs|videoSound|podRate|episode|runs|heard|shows)$/;   // never the search key
function backup() {
  const data = {};
  for (const k of Object.keys(localStorage)) if (k.startsWith('rb.') && COPIED.test(k.slice(3))) data[k.slice(3)] = store.get(k.slice(3), null);
  return JSON.stringify({ app: 'running-buddy', version: 1, saved: new Date().toISOString(), data });
}
async function exportBackup() {
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const name = `running-buddy-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
  const file = new File([backup()], name, { type: 'application/json' });
  // On a phone, the Share sheet offers Save to Files; a plain download does not always work from the Home Screen.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      $('backupnote').textContent = 'Exported.';
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  const link = el('a', { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  $('backupnote').textContent = `Saved as ${name}.`;
}
// Adds to what is here and never replaces it: the same run is not added twice, and the latest place in an episode wins.
function importBackup(text) {
  const { app, data } = JSON.parse(text);
  if (app !== 'running-buddy' || !data || typeof data !== 'object') throw new Error('not a backup');
  const list = x => Array.isArray(x) ? x : [];
  const okEpisode = e => typeof e?.id === 'string' && typeof e.title === 'string' && /^https:/.test(e.url);
  const newRuns = list(data.runs).filter(x => [x?.at, x?.seconds, x?.km].every(Number.isFinite) && /^[\w-]{11}$/.test(x.video?.id) && !runs.some(y => y.at === x.at && ranOn(y) >= ranOn(x)));
  const newShows = list(data.shows).filter(s => /^\d+$/.test(s?.id) && s.name && !shows.some(y => y.id === s.id));
  runs = [...runs.filter(y => !newRuns.some(x => x.at === y.at)), ...newRuns].sort((a, b) => ranOn(b) - ranOn(a));
  shows = [...shows, ...newShows];
  for (const [id, h] of Object.entries(data.heard || {})) {
    if (okEpisode(h?.episode) && Number.isFinite(h.at) && Number.isFinite(h.when) && !(heard[id]?.when >= h.when)) heard[id] = h;
  }
  myMusic = [...myMusic, ...list(data.myMusic).filter(m => /^[\w-]{11}$/.test(m?.id) && !myMusic.some(y => y.id === m.id))];
  lists = [...lists, ...list(data.lists).filter(l => /^[\w-]{10,}$/.test(l?.id) && l.title && l.videos?.length && l.videos.every(v => /^[\w-]{11}$/.test(v?.id)) && l.videos[l.at] && !lists.some(y => y.id === l.id))];
  for (const [id, p] of Object.entries(data.places || {})) if (Number.isFinite(p?.at) && Number.isFinite(p.when) && !(places[id]?.when >= p.when)) places[id] = p;
  programs = [...programs, ...list(data.programs).filter(p => typeof p?.id === 'string' && p.name && Array.isArray(p.videos) && p.videos.every(v => /^[\w-]{11}$/.test(v?.id)) && !programs.some(y => y.id === p.id))
    .map(p => ({ id: p.id, name: String(p.name), lists: list(p.lists).filter(l => /^[\w-]{10,}$/.test(l)), videos: p.videos, at: p.videos[p.at] ? p.at : 0, done: p.done && typeof p.done === 'object' ? p.done : {} }))];
  saveProgram();
  store.set('lists', lists);
  store.set('places', places);
  store.set('myMusic', myMusic);
  store.set('runs', runs);
  store.set('shows', shows);
  store.set('heard', heard);
  for (const [k, v] of Object.entries(data)) {
    if (!COPIED.test(k) || ['runs', 'shows', 'heard', 'myMusic', 'lists', 'places', 'programs'].includes(k) || store.get(k, null) !== null) continue;
    if (k !== 'episode' || okEpisode(v)) store.set(k, v);
  }
  const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return `Added ${count(newRuns.length, 'run')} and ${count(newShows.length, 'podcast')}.`;
}
let imported = false;
$('export').onclick = exportBackup;
$('import').onclick = () => $('importfile').click();
$('importfile').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    $('backupnote').textContent = importBackup(await file.text());
    imported = true;
  } catch { $('backupnote').textContent = 'That file is not a Running buddy backup.'; }
  e.target.value = '';
};
$('settings').addEventListener('close', () => { if (imported) location.reload(); });     // so the imported settings apply

function setSpeed(dir) {
  const step = units === 'mi' ? 0.5 * KM_PER_MI : 0.5;
  run.kmh = clamp((Math.round(run.kmh / step) + dir) * step, step * 2, 25);
  store.set('kmh', run.kmh);
  draw();
  clearTimeout(run.wait);
  run.wait = setTimeout(applyRate, 700);
}

/* The video should move as fast as the runner: running speed / speed it was filmed at.
   Ask for the exact rate first; if YouTube rounds it, use the nearest step it offers.
   A change of rate can make the player load again, so never ask while it is loading,
   and do not keep repeating a rate it has just been given. */
function applyRate() {
  const p = run?.player;
  if (!p?.setPlaybackRate || run.state === BUFFERING) return;
  const r = run, want = clamp(+round(r.kmh / r.filmed, 0.05).toFixed(2), 0.25, 2);
  const steps = p.getAvailablePlaybackRates?.() || [];
  const nearest = steps.length > 1 ? steps.reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a) : want;
  const ask = r.stepsOnly ? nearest : want;
  if (Math.abs(p.getPlaybackRate() - ask) < 0.01) return;
  if (ask === r.sent && Date.now() - r.sentAt < 15000) return;
  r.sent = ask;
  r.sentAt = Date.now();
  p.setPlaybackRate(ask);
  const n = ++r.asked;
  setTimeout(() => {
    if (run !== r || n !== r.asked || r.stepsOnly || r.state !== PLAYING) return;
    if (Math.abs(p.getPlaybackRate() - ask) > 0.01) { r.stepsOnly = true; applyRate(); }
  }, 1200);
}

function scenery(factor) {
  run.filmed = clamp(run.filmed * factor, 2, 25);
  store.set('filmed.' + run.video.id, run.filmed);
  applyRate();
}

/* YouTube has no way to choose the quality: it goes by "viewing conditions". The player is made as small as YouTube allows
   (200 pixels high) and enlarged to fill its place, so YouTube sends a smaller picture. That is what made Screen Mirroring to the
   Apple TV smooth, in full screen too, so do not change it. In full screen YouTube decides alone; Anis found it smooth.
   On its side, iPhones push the picture sideways inside the player by the size of the camera cutout, so it gets that much room on both sides. */
const QUALITY = { tiny: '144p', small: '240p', medium: '360p', large: '480p', hd720: '720p', hd1080: '1080p', hd1440: '1440p', hd2160: '2160p', highres: '4K' };
let lowQuality = store.get('lowQuality', true);
function fitVideo() {
  const f = $('stage').querySelector('iframe');
  if (!f) return;
  const w = $('stage').clientWidth, h = $('stage').clientHeight, css = getComputedStyle($('stage'));
  const cutout = innerWidth > innerHeight ? Math.max(parseFloat(css.getPropertyValue('--left')) || 0, parseFloat(css.getPropertyValue('--right')) || 0) : 0;
  const wide = 200 * 16 / 9 + 2 * cutout, k = Math.min(h / 200, w / wide);
  if (!lowQuality || k <= 1) { f.style.cssText = ''; return; }
  f.style.cssText = `position:absolute;left:${(w - wide * k) / 2}px;top:${(h - 200 * k) / 2}px;width:${wide}px;height:200px;transform:scale(${k});transform-origin:0 0`;
}
// During a run the page stays clear of the camera cutout. Then iPhones have nothing to push inside the player (see fitVideo), and
// the picture can be as high as the screen. Should a phone ignore this, fitVideo still leaves the room.
function clearOfCutout(on) {
  document.querySelector('meta[name=viewport]').content = `width=device-width, initial-scale=1, viewport-fit=${on ? 'auto' : 'cover'}`;
}
// Large view: the video alone, on its side, with only the button to come back. Unlike YouTube's full screen it keeps the small player.
function setLarge(on) {
  $('run').classList.toggle('large', on);
  $('run').scrollTop = 0;
  $('stripLarge').setAttribute('aria-label', on ? 'Show the buttons' : 'Video alone');
}
$('stripLarge').onclick = () => setLarge(!$('run').classList.contains('large'));
new ResizeObserver(fitVideo).observe($('stage'));
addEventListener('resize', fitVideo);
$('lowquality').checked = lowQuality;
$('lowquality').onchange = e => { lowQuality = e.target.checked; store.set('lowQuality', lowQuality); };

async function keepAwake() {
  const r = run;
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (run === r && r) r.lock = lock; else lock?.release();
  } catch { /* not supported, or low power mode */ }
}
document.addEventListener('visibilitychange', () => { if (run && !document.hidden) { run.last = Date.now(); keepAwake(); } });

// Off by default: YouTube speeds the sound up with the picture, and a muted video lets the runner's own music play.
let soundOn = store.get('videoSound', false);
function applySound() { soundOn ? run.player?.unMute?.() : run.player?.mute?.(); }
function drawToggles() {
  $('sound').setAttribute('aria-pressed', soundOn);
  $('sound').setAttribute('aria-label', soundOn ? 'Turn the video sound off' : 'Turn the video sound on');
}
drawToggles();

$('slower').onclick = () => setSpeed(-1);
$('faster').onclick = () => setSpeed(1);
$('feelsSlow').onclick = () => scenery(1 / 1.1);
$('feelsFast').onclick = () => scenery(1.1);
// Full screen for the video alone. iPhones only allow YouTube's own button for it, inside the player, so nothing may crop the player.
const wide = () => { const f = $('stage').querySelector('iframe'); return f && (f.requestFullscreen || f.webkitRequestFullscreen)?.call(f); };
$('full').hidden = !(document.fullscreenEnabled || document.webkitFullscreenEnabled);
$('full').onclick = wide;
// On its side, a narrow strip beside the video holds what is needed while running; everything else is one scroll down.
$('stripFaster').onclick = () => setSpeed(1);
$('stripSlower').onclick = () => setSpeed(-1);
$('stripPlay').onclick = () => { if (running()) hold(); else release(); };
$('stripMore').onclick = () => $('panel').scrollIntoView({ behavior: 'smooth' });
$('stripUp').onclick = () => $('run').scrollTo({ top: 0, behavior: 'smooth' });
$('sound').onclick = () => { soundOn = !soundOn; store.set('videoSound', soundOn); drawToggles(); applySound(); };
$('end').onclick = () => askEnd();
$('later').onclick = () => endRun(true);
$('done').onclick = () => endRun(false);
$('keepon').onclick = keepRunning;
$('summary').oncancel = e => { e.preventDefault(); if ($('keepon').hidden) endRun(false); else keepRunning(); };
document.addEventListener('keydown', e => {
  if (!run || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowUp') { e.preventDefault(); setSpeed(1); }
  if (e.key === 'ArrowDown') { e.preventDefault(); setSpeed(-1); }
});

function leave() {
  const r = run;
  stopMusic();
  run = null;
  clearInterval(r.timer);
  clearTimeout(r.wait);
  r.lock?.release();
  r.player?.destroy?.();
  $('stage').replaceChildren();
  $('run').hidden = true;
  $('menu').hidden = false;
  clearOfCutout(false);
  goTab(tab === 'programs' ? 'programs' : 'home');
  prepareMix();
}
// End stops everything and asks: finish it later, or done? At the end of the video there is nothing left to finish.
function askEnd(over = false) {
  const r = run;
  if (r.asking) return;
  if (r.seconds < 5) { leave(); return; }
  r.asking = true;
  saveRun(!over);
  audio.pause();
  r.mix?.pauseVideo?.();
  r.player?.pauseVideo?.();
  const p = programOf(r.program);
  $('sumtitle').textContent = over ? (p ? 'Program finished' : 'Run finished') : 'Stop here?';
  $('later').hidden = $('keepon').hidden = over;
  $('done').classList.toggle('main', over);
  const { seconds, km, stalls, stalled } = r;
  $('sumtext').textContent = `${toUser(km).toFixed(2)} ${units === 'mi' ? 'miles' : 'km'} in ${clock(seconds)}.${over ? '' : p ? ' Finish later keeps your place in the program.' : ' Finish later keeps this run at the top of the first screen.'}`
    + (stalls ? ` The video stopped to load ${stalls === 1 ? 'once' : `${stalls} times`}, ${Math.round(stalled)} seconds in all.` : '');
  if ($('listening').open) $('listening').close();
  $('summary').showModal();
}
function keepRunning() {
  const r = run;
  $('summary').close();
  r.asking = false;
  r.last = Date.now();
  release();
}
function endRun(paused) {
  saveRun(paused);
  // Done past the middle of a video counts it as run; earlier, the program starts it again next time.
  const p = programOf(run.program);
  if (p && !paused && !p.done[run.video.id] && run.of && run.pos > run.of / 2) markDone(p, run.video.id);
  $('summary').close();
  leave();
  scrollTo(0, 0);
}

show(RUNS, '');
prepareMix();

/* ---------- on the Home Screen ---------- */
const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
let installPrompt = null;      // Chrome and Android can install with one tap; iPhones need the Share menu
function drawInstall(done = installed) {
  $('install').hidden = done;
  $('installhint').hidden = done || store.get('nohint', false);
}
function openInstall() {
  if (installPrompt) { installPrompt.prompt(); installPrompt = null; return; }
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const share = '<svg class="i" viewBox="0 0 24 24" role="img" aria-label="Share"><path d="M12 15V3.500M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
  const steps = apple ? [`Tap Share ${share} in your browser. In Safari it may be behind the three dots.`, 'Choose Add to Home Screen. You may need to scroll down or tap More.', 'Keep Open as Web App on, then tap Add.']
    : /Android/.test(navigator.userAgent) ? ['Open your browser’s menu (the three dots).', 'Tap Add to Home screen or Install app.']
    : /Mac/.test(navigator.userAgent) ? [`In Safari, click Share ${share}, then Add to Dock.`, 'In Chrome, open the three dots menu, then Cast, Save and Share, then Install.']
    : ['Open your browser’s menu.', 'Choose the option to install this page as an app.'];
  $('installsteps').innerHTML = steps.map(s => `<li><span>${s}</span></li>`).join('');
  $('settings').close();
  $('installing').showModal();
}
document.querySelectorAll('.openinstall').forEach(b => { b.onclick = openInstall; });
$('nohint').onclick = () => { store.set('nohint', true); drawInstall(); };
$('closeinstall').onclick = () => $('installing').close();
$('installing').onclick = e => { if (e.target === $('installing')) $('installing').close(); };
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
addEventListener('appinstalled', () => drawInstall(true));
drawInstall();

// There is no reload button on the Home Screen, so look for a new version when the app is opened again.
const VERSION = document.querySelector('script[src^="app.js"]').getAttribute('src');
let checked = Date.now();
async function update(opening) {
  if (run || document.hidden || (opening !== true && Date.now() - checked < 60000)) return;
  checked = Date.now();
  try {
    const page = await (await fetch('./', { cache: 'reload' })).text();   // also refreshes the browser's own copy
    const latest = /app\.js\?v=\d+/.exec(page)?.[0];
    const busy = run || document.querySelector('dialog[open]:not(.page)') || $('place').value;
    if (!latest || latest === VERSION || busy) return;
    if (opening === true && sessionStorage.getItem('tried') === latest) return;      // never reload in circles
    sessionStorage.setItem('tried', latest);
    location.reload();
  } catch { /* offline: keep what we have */ }
}
document.addEventListener('visibilitychange', update);
update(true);
$('version').textContent = `Version ${VERSION.split('=')[1]}.`;
