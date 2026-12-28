'use strict';
const $ = id => document.getElementById(id);

/* ---------- saved on this device ---------- */
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem('rb.' + k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem('rb.' + k, JSON.stringify(v)); } catch { /* private browsing */ } },
};
const KM_PER_MI = 1.609344;
const FILMED_KMH = { run: 10, walk: 5 };       // starting guess, corrected with the "Scenery too…" buttons
let units = store.get('units', 'km');
let every = store.get('every', 120);
let kind = 'run';
let searchNo = 0;

/* ---------- library ---------- */
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
const decode = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function show(list, heading) {
  $('heading').textContent = heading;
  $('heading').hidden = !list.length;
  $('results').replaceChildren(...list.map(v => {
    const img = el('img', { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: '', loading: 'lazy' });
    const pic = el('span', { className: 'pic' }, img);
    if (v.length) pic.append(el('span', { className: 'len', textContent: v.length }));
    const b = el('button', { type: 'button' }, pic, el('b', { textContent: v.title }), el('small', { textContent: v.channel }));
    b.onclick = () => startRun(v);
    return el('li', {}, b);
  }));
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

async function searchYouTube(place, k) {
  const cacheKey = `s.${k}.${plain(place)}`;
  const hit = store.get(cacheKey);
  if (hit && Date.now() - hit.at < 7 * 864e5) return hit.list;
  const found = await yt('search', {
    part: 'snippet', type: 'video', videoEmbeddable: 'true', videoDuration: 'long', maxResults: 24,
    q: k === 'walk' ? `${place} virtual walk 4k walking tour` : `${place} virtual run treadmill running POV`,
  });
  const ids = found.items.map(i => i.id.videoId);
  const info = ids.length ? await yt('videos', { part: 'contentDetails', id: ids.join() }) : { items: [] };
  const mins = Object.fromEntries(info.items.map(i => [i.id, minutes(i.contentDetails.duration)]));
  const list = found.items.map(i => ({
    id: i.id.videoId, title: decode(i.snippet.title), channel: decode(i.snippet.channelTitle),
    length: mins[i.id.videoId] ? `${mins[i.id.videoId]} min` : '', place, kind: k,
  }));
  store.set(cacheKey, { at: Date.now(), list });
  return list;
}

async function search() {
  const place = $('place').value.trim();
  const mine = ++searchNo;
  $('more').hidden = true;
  if (!place) { $('note').textContent = ''; show(RUNS, 'Ready to run'); return; }
  const words = plain(place).split(/\s+/);
  const local = RUNS.filter(r => { const t = plain(`${r.title} ${r.tags} ${r.place}`); return words.every(w => t.includes(w)); });
  const manual = text => {
    $('note').textContent = text;
    $('yt').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${place} ${kind === 'walk' ? 'virtual walk 4k' : 'virtual run treadmill'}`);
    $('more').hidden = false;
    show(local, 'Ready to run');
  };
  if (!store.get('key', '')) {
    manual('Add a free search key in Settings and this box will search all of YouTube. Until then:');
    return;
  }
  $('note').textContent = `Searching for ${place}…`;
  try {
    const list = await searchYouTube(place, kind);
    if (mine !== searchNo) return;
    if (!list.length) { manual(`No long ${kind === 'walk' ? 'walks' : 'runs'} found for ${place}. Try ${kind === 'walk' ? 'a bigger place nearby' : 'Walks, or a bigger place nearby'}.`); return; }
    $('note').textContent = '';
    show(list, `${kind === 'walk' ? 'Walks' : 'Runs'} in ${place}`);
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
document.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => {
  kind = b.dataset.kind;
  document.querySelectorAll('[data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b));
  if ($('place').value.trim()) search();
});
$('paste').onsubmit = e => {
  e.preventDefault();
  const id = videoId($('link').value);
  if (!id) { $('note').textContent = 'That is not a YouTube video link. Copy it with Share, then Copy link.'; return; }
  $('link').value = '';
  startRun({ id, title: '', channel: '', place: $('place').value.trim(), kind });
};
$('units').value = units;
$('units').onchange = e => { units = e.target.value; store.set('units', units); };
$('every').value = every;
$('every').onchange = e => { every = +e.target.value; store.set('every', every); };
$('key').value = store.get('key', '');
$('keyform').onsubmit = e => {
  e.preventDefault();
  store.set('key', $('key').value.trim());
  $('keynote').textContent = $('key').value.trim() ? 'Saved. Search for a place to try it.' : 'Key removed.';
};

/* ---------- what the coach knows about the place (Wikipedia) ---------- */
async function wiki(params) {
  const r = await fetch('https://en.wikipedia.org/w/api.php?' + new URLSearchParams({ origin: '*', action: 'query', format: 'json', formatversion: 2, redirects: 1, ...params }));
  if (!r.ok) throw Error('wikipedia');
  return ((await r.json()).query?.pages || []).sort((a, b) => (a.index || 0) - (b.index || 0));
}
function sentences(text) {
  const clean = text.replace(/\s*\([^()]*\)/g, '').replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1');
  // Not a break after an initial or a common short form ("St. Paul", "J. Smith").
  return clean.replace(/([.!?]) (?=[A-Z0-9"“])/g, (m, p, at) => /(?:\b[A-Z]|\b(?:St|Mt|Dr|Mr|Mrs|vs|c|ca|No))$/.test(clean.slice(0, at)) ? m : p + '\n')
    .split('\n').filter(s => s.length > 25);
}
async function placeFacts(place) {
  if (!place) return [];
  const intro = { prop: 'extracts|coordinates', exintro: 1, explaintext: 1, coprop: 'type' };
  let [page] = await wiki({ ...intro, titles: place });
  if (!page?.extract || /may refer to/.test(page.extract.slice(0, 200))) [page] = await wiki({ ...intro, generator: 'search', gsrsearch: place, gsrlimit: 1 });
  if (!page?.extract) return [];
  const s = sentences(page.extract).slice(0, 12), facts = [];
  for (let i = 0; i < s.length; i += 2) facts.push(s.slice(i, i + 2).join(' '));
  const c = page.coordinates?.[0];
  if (c && !/country|adm1st/.test(c.type || '')) {
    const near = await wiki({
      prop: 'extracts', exintro: 1, explaintext: 1, exlimit: 20,
      generator: 'geosearch', ggscoord: `${c.lat}|${c.lon}`, ggsradius: 5000, ggslimit: 20,
    }).catch(() => []);
    const spots = near.filter(p => p.pageid !== page.pageid && p.extract?.length > 120)
      .map(p => `Somewhere near here: ${sentences(p.extract).slice(0, 2).join(' ')}`);
    // Alternate the place itself with what is around it.
    return facts.flatMap((f, i) => spots[i] ? [f, spots[i]] : [f]).concat(spots.slice(facts.length));
  }
  return facts;
}

/* ---------- the run ---------- */
const PLAYING = 1, BUFFERING = 3, ENDED = 0;
const ytReady = new Promise(done => { window.onYouTubeIframeAPIReady = done; });
document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));

let run = null;
const round = (n, step) => Math.round(n / step) * step;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const toUser = km => units === 'mi' ? km / KM_PER_MI : km;
const clock = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

function startRun(video) {
  const r = run = {
    video, kmh: store.get('kmh', 8), seconds: 0, km: 0, last: 0, state: -1, started: false,
    filmed: store.get('filmed.' + video.id, FILMED_KMH[video.kind]),
    facts: [], tips: 0, turn: 0, nextTalk: 45, player: null, stepsOnly: false, timer: 0, lock: null, asked: 0,
  };
  $('library').hidden = true;
  $('run').hidden = false;
  $('stage').replaceChildren(el('div', { id: 'player' }));
  scrollTo(0, 0);
  draw();
  $('say').textContent = 'Press play on the video when you are ready to run.';
  unlockVoice();
  placeFacts(video.place).then(f => { r.facts = f; }).catch(() => { /* the coach still gives running cues */ });
  keepAwake();
  ytReady.then(() => {
    if (run !== r) return;
    r.player = new YT.Player('player', {
      width: '100%', height: '100%', videoId: video.id,
      playerVars: { playsinline: 1, rel: 0, autoplay: 1, origin: location.origin },
      events: {
        onReady: () => { if (run === r) { applySound(); applyRate(); } },
        onStateChange: e => { if (run === r) onState(e.data); },
        onPlaybackRateChange: () => { if (run === r) draw(); },
        onError: e => { if (run === r) onPlayerError(e.data); },
      },
    });
  });
  r.timer = setInterval(tick, 500);
}

function onState(state) {
  run.state = state;
  run.last = Date.now();
  if (state === PLAYING) {
    applyRate();
    if (!run.started) {
      run.started = true;
      const where = run.video.title && run.video.kind === 'run' && RUNS.includes(run.video) ? run.video.title : run.video.place;
      talk(`${where ? `Welcome to ${where}. ` : 'Here we go. '}Start easy and let your legs warm up.`);
    }
  }
  if (state === ENDED) endRun();
}

function onPlayerError(code) {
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
    if (run.seconds >= run.nextTalk) { run.nextTalk = run.seconds + every; coachTurn(); }
  }
  draw();
}

function draw() {
  const u = units === 'mi' ? 'mi' : 'km';
  $('speed').textContent = toUser(run.kmh).toFixed(1);
  $('unit').textContent = units === 'mi' ? 'mph' : 'km/h';
  $('time').textContent = clock(run.seconds);
  $('dist').textContent = `${toUser(run.km).toFixed(2)} ${u}`;
  const rate = run.player?.getPlaybackRate?.() || 1;
  $('rate').textContent = `${+rate.toFixed(2)}×`;
}

function setSpeed(dir) {
  const step = units === 'mi' ? 0.5 * KM_PER_MI : 0.5;
  run.kmh = clamp((Math.round(run.kmh / step) + dir) * step, step * 2, 25);
  store.set('kmh', run.kmh);
  draw();
  clearTimeout(run.wait);
  run.wait = setTimeout(applyRate, 350);
}

/* The video should move as fast as the runner: running speed / speed it was filmed at.
   Ask for the exact rate first; if YouTube rounds it, use the nearest step it offers. */
function applyRate() {
  const p = run?.player;
  if (!p?.setPlaybackRate) return;
  const r = run, want = clamp(+round(r.kmh / r.filmed, 0.05).toFixed(2), 0.25, 2);
  const steps = p.getAvailablePlaybackRates?.() || [];
  const nearest = steps.length > 1 ? steps.reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a) : want;
  const ask = r.stepsOnly ? nearest : want;
  if (Math.abs(p.getPlaybackRate() - ask) < 0.01) return;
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

async function keepAwake() {
  const r = run;
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (run === r && r) r.lock = lock; else lock?.release();
  } catch { /* not supported, or low power mode */ }
}
document.addEventListener('visibilitychange', () => { if (run && !document.hidden) { run.last = Date.now(); keepAwake(); } });

/* ---------- coach ---------- */
const TIPS = [
  'Drop your shoulders and keep your hands loose.',
  'Look ahead at the path, not down at your feet.',
  'Short, light steps. Let your feet land under you.',
  'Breathe out fully, and find a rhythm you can hold.',
  'You should still be able to say a short sentence. If not, slow down a little.',
  'Stand tall, and lean forward slightly from the ankles.',
  'If you are thirsty, this is a good moment for a sip of water.',
];
let coachOn = store.get('coach', true), soundOn = store.get('sound', true);

function progress() {
  const m = Math.round(run.seconds / 60), d = toUser(run.km).toFixed(1);
  return `${m} ${m === 1 ? 'minute' : 'minutes'}, ${d} ${units === 'mi' ? 'miles' : 'kilometres'}.`;
}
function coachTurn() {
  const fact = run.turn++ % 2 === 0 ? run.facts.shift() : null;
  talk(fact || `${progress()} ${TIPS[run.tips++ % TIPS.length]}`);
}
function unlockVoice() {           // iPhones only allow speech that began with a tap
  if (!coachOn || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  speechSynthesis.speak(u);
}
function voice() {
  const v = speechSynthesis.getVoices().filter(x => /^en/i.test(x.lang));
  return v.find(x => /premium|enhanced|natural/i.test(x.name)) || v.find(x => /samantha|google us english/i.test(x.name)) || v.find(x => x.default) || v[0];
}
function talk(text) {
  if (!coachOn) return;
  $('say').textContent = text;
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text), v = voice(), p = run.player;
  u.lang = 'en-US';
  if (v) { u.voice = v; u.lang = v.lang; }
  let back;
  const restore = () => { clearTimeout(back); if (run?.player === p) p?.setVolume?.(100); };
  u.onstart = () => p?.setVolume?.(25);    // iPhones ignore this and mix both sounds
  u.onend = u.onerror = restore;
  back = setTimeout(restore, 45000);
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
function applySound() { soundOn ? run.player?.unMute?.() : run.player?.mute?.(); }
function drawToggles() {
  $('coach').textContent = `Coach ${coachOn ? 'on' : 'off'}`; $('coach').setAttribute('aria-pressed', coachOn);
  $('sound').textContent = `Sound ${soundOn ? 'on' : 'off'}`; $('sound').setAttribute('aria-pressed', soundOn);
}
drawToggles();

$('slower').onclick = () => setSpeed(-1);
$('faster').onclick = () => setSpeed(1);
$('feelsSlow').onclick = () => scenery(1 / 1.1);
$('feelsFast').onclick = () => scenery(1.1);
$('coach').onclick = () => { coachOn = !coachOn; store.set('coach', coachOn); drawToggles(); if (coachOn) unlockVoice(); else { window.speechSynthesis?.cancel(); $('say').textContent = ''; } };
$('sound').onclick = () => { soundOn = !soundOn; store.set('sound', soundOn); drawToggles(); applySound(); };
$('end').onclick = endRun;
$('done').onclick = () => $('summary').close();
document.addEventListener('keydown', e => {
  if (!run || e.metaKey || e.ctrlKey) return;
  if (e.key === 'ArrowUp') { e.preventDefault(); setSpeed(1); }
  if (e.key === 'ArrowDown') { e.preventDefault(); setSpeed(-1); }
});

function leave() {
  const r = run;
  run = null;
  clearInterval(r.timer);
  clearTimeout(r.wait);
  window.speechSynthesis?.cancel();
  r.lock?.release();
  r.player?.destroy?.();
  $('stage').replaceChildren();
  $('run').hidden = true;
  $('library').hidden = false;
}
function endRun() {
  const { seconds, km, video } = run;
  leave();
  if (seconds < 5) return;
  const where = video.place ? ` in ${video.place}` : '';
  $('sumtext').textContent = `${toUser(km).toFixed(2)} ${units === 'mi' ? 'miles' : 'km'} in ${clock(seconds)}${where}.`;
  $('summary').showModal();
}

show(RUNS, 'Ready to run');
