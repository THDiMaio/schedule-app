/* Master Schedule — single-file app. No build step.
   Code is public; personal data lives in a private repo and is read with the user's token. */
(() => {
  'use strict';

  const VERSION = '1.7.1';
  const K = { cfg: 'ms.cfg', data: 'ms.data', sha: 'ms.sha', pending: 'ms.pending', notified: 'ms.notified', tab: 'ms.tab' };
  const DEFAULT_REPO = { owner: 'THDiMaio', repo: 'Ty-s-Master-Schedule', path: 'data.json', branch: 'main' };

  const TABS = [
    { id: 'today', label: 'Today' },
    { id: 'calendar', label: 'Calendar' },
    { id: 'classes', label: 'Classes' },
    { id: 'todos', label: 'To-dos' },
    { id: 'calls', label: 'Calls' },
    { id: 'gym', label: 'Gym' },
    { id: 'nightlife', label: 'Nightlife' },
    { id: 'travel', label: 'Travel' },
  ];
  const MOBILE_TABS = ['today', 'calendar', 'travel', 'todos', 'more'];
  const CATS = { general: 'General', classes: 'Class', travel: 'Travel', nightlife: 'Nightlife', gym: 'Gym', calls: 'Call' };
  const NIGHTLIFE_LINKS = [
    ['Resident Advisor', 'https://ra.co/events/es/madrid'],
    ['Dice', 'https://dice.fm/browse/madrid'],
    ['Xceed', 'https://xceed.me/en/madrid/events'],
    ['Fever', 'https://feverup.com/en/madrid'],
  ];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  const EMPTY = { schemaVersion: 1, settings: {}, terms: [], classes: [], trips: [], events: [], todos: [], calls: [], reminders: [] };

  const state = {
    cfg: load(K.cfg, null),
    data: load(K.data, null),
    sha: load(K.sha, null),
    pending: load(K.pending, []),
    tab: load(K.tab, 'today'),
    calMonth: null,
    calSelected: null,
    sync: 'idle',
    syncMsg: '',
    lastSync: null,
    weather: null,
    timers: [],
  };
  if (window.desktop?.isDesktop) document.documentElement.classList.add('desktop');

  /* ================= Dates ================= */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
  };
  const DEVICE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  /** Wall-clock time in a named zone (e.g. a flight leaving JFK) -> real instant. */
  const parseTz = (str, tz) => {
    const d = parse(str);
    if (!d || !tz || !/T/.test(str) || tz === DEVICE_TZ) return d;
    const guess = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
    const offsetAt = (t) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
      return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
    };
    let t = guess - offsetAt(guess);
    t = guess - offsetAt(t);
    return new Date(t);
  };
  const tzCity = (tz) => (tz || '').split('/').pop().replace(/_/g, ' ');
  const fmtIn = (d, tz) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
  const dayDiff = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
  const fmtTime = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const fmtDay = (d, o = {}) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...o });
  const fmtShort = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const rel = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`);
  const tzTime = (tz) => new Date().toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const countdown = (ms) => {
    const m = Math.round(ms / 60000);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ${m % 60}m`;
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h`;
  };

  /* ================= Data model ================= */
  const D = () => state.data || EMPTY;
  const settings = () => ({
    home: { name: 'Madrid', lat: 40.4168, lon: -3.7038, tz: 'Europe/Madrid' },
    secondaryClock: { label: 'New York', tz: 'America/New_York' },
    defaultReminderMinutes: 30,
    ...(D().settings || {}),
  });
  const DOWMAP = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, su: 0, m: 1, t: 2, w: 3, r: 4, th: 4, f: 5, sa: 6, u: 0 };
  const normDays = (days) => (days || []).map((x) => (typeof x === 'number' ? x : DOWMAP[String(x).toLowerCase().slice(0, 3)] ?? DOWMAP[String(x).toLowerCase()])).filter((x) => x !== undefined);

  /** Expand everything that has a date into concrete occurrences within [from, to). */
  function occurrences(from, to) {
    const out = [];
    const data = D();
    const push = (o) => {
      const end = o.end || o.start;
      if (o.start < to && end >= from) out.push(o);
    };
    for (const e of data.events || []) {
      const s = parseTz(e.start, e.tz);
      if (!s) continue;
      const allDay = !!e.allDay || !/T/.test(e.start);
      let en = parseTz(e.end, e.endTz || e.tz);
      if (allDay && en) en = new Date(en.getFullYear(), en.getMonth(), en.getDate(), 23, 59);
      const dur = en ? en - s : 0;
      const base = { title: e.title, allDay, category: CATS[e.category] ? e.category : 'general', location: e.location, notes: e.notes, src: { type: 'event', id: e.id }, remind: e.remind, tz: e.tz, endTz: e.endTz || e.tz };
      if (e.repeat && e.repeat.freq) {
        const until = parse(e.repeat.until) ? addDays(parse(e.repeat.until), 1) : to;
        const days = e.repeat.freq === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : normDays(e.repeat.days?.length ? e.repeat.days : [s.getDay()]);
        const skip = new Set(e.repeat.except || []);
        for (let d = startOfDay(from > s ? from : s); d < to && d < until; d = addDays(d, 1)) {
          if (!days.includes(d.getDay()) || skip.has(ymd(d))) continue;
          const st = new Date(d.getFullYear(), d.getMonth(), d.getDate(), s.getHours(), s.getMinutes());
          if (st < s && ymd(st) !== ymd(s)) continue;
          push({ ...base, key: `${e.id}@${ymd(d)}`, start: st, end: dur ? new Date(+st + dur) : null });
        }
      } else {
        push({ ...base, key: e.id, start: s, end: en });
      }
    }
    for (const c of data.classes || []) {
      const term = (data.terms || []).find((t) => t.id === c.termId) || (data.terms || [])[0] || {};
      const rs = parse(c.startDate || term.start), re = parse(c.endDate || term.end);
      if (!rs || !re || !c.start) continue;
      const [sh, sm] = c.start.split(':').map(Number);
      const [eh, em] = (c.end || c.start).split(':').map(Number);
      const days = normDays(c.days);
      for (let d = startOfDay(from > rs ? from : rs); d < to && d <= re; d = addDays(d, 1)) {
        if (!days.includes(d.getDay()) || (c.except || []).includes(ymd(d))) continue;
        push({
          key: `${c.id}@${ymd(d)}`, title: c.code ? `${c.code} · ${c.name}` : c.name,
          start: new Date(d.getFullYear(), d.getMonth(), d.getDate(), sh, sm),
          end: new Date(d.getFullYear(), d.getMonth(), d.getDate(), eh, em),
          allDay: false, category: 'classes', location: c.room, src: { type: 'class', id: c.id },
        });
      }
    }
    const linked = new Set((data.events || []).map((e) => e.trip).filter(Boolean));
    for (const t of data.trips || []) {
      if (linked.has(t.id)) continue;
      const s = parse(t.start);
      if (!s) continue;
      const e = parse(t.end);
      push({ key: `trip-${t.id}`, title: t.name, start: s, end: e ? new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59) : null, allDay: true, category: 'travel', location: t.place, src: { type: 'trip', id: t.id } });
    }
    for (const c of data.calls || []) {
      if (c.done || !c.when) continue;
      const s = parse(c.when);
      push({ key: c.id, title: `Call ${c.who}`, start: s, end: null, allDay: !/T/.test(c.when), category: 'calls', notes: c.notes, src: { type: 'call', id: c.id } });
    }
    out.sort((a, b) => a.start - b.start || (b.allDay - a.allDay));
    return out;
  }
  const onDay = (occ, day) => {
    const s = startOfDay(day), e = addDays(s, 1);
    return occ.start < e && (occ.end || occ.start) >= s;
  };

  /* ================= GitHub sync ================= */
  const b64encode = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

  async function ghFetch(method, body) {
    const c = state.cfg;
    const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}` + (method === 'GET' ? `?ref=${encodeURIComponent(c.branch)}&t=${Date.now()}` : '');
    const res = await fetch(url, {
      method, cache: 'no-store',
      headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const err = new Error(`GitHub ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }
  async function pull() {
    const j = await ghFetch('GET');
    return { data: JSON.parse(b64decode(j.content)), sha: j.sha };
  }
  async function push(data, sha, message) {
    data.updated = new Date().toISOString();
    const j = await ghFetch('PUT', { message, content: b64encode(JSON.stringify(data, null, 2) + '\n'), sha, branch: state.cfg.branch });
    return j.content.sha;
  }

  /* ---- Daily photo: stored as a file in the private repo, fetched with the token ---- */
  const repoFileUrl = (path) => `https://api.github.com/repos/${encodeURIComponent(state.cfg.owner)}/${encodeURIComponent(state.cfg.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  async function loadPhoto() {
    const ph = settings().dailyPhoto;
    if (!ph?.path || !state.cfg?.token) return;
    if (state.photo?.path === ph.path) return;
    try {
      const cache = 'caches' in window ? await caches.open('ms-photos') : null;
      let res = cache && (await cache.match(`/photo/${ph.path}`));
      if (!res) {
        const r = await fetch(`${repoFileUrl(ph.path)}?ref=${encodeURIComponent(state.cfg.branch)}`, { headers: { Authorization: `Bearer ${state.cfg.token}`, Accept: 'application/vnd.github.raw' }, cache: 'no-store' });
        if (!r.ok) return;
        const blob = await r.blob();
        if (cache) { await Promise.all((await cache.keys()).map((k) => cache.delete(k))); await cache.put(`/photo/${ph.path}`, new Response(blob)); }
        res = new Response(blob);
      }
      if (state.photo?.url) URL.revokeObjectURL(state.photo.url);
      state.photo = { path: ph.path, url: URL.createObjectURL(await res.blob()) };
      const hero = $('#hero-img'); if (hero) hero.style.backgroundImage = `url("${state.photo.url}")`; else if (state.tab === 'today') render();
    } catch { /* keep previous photo */ }
  }
  async function uploadPhoto(file, caption) {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.84));
    const b64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(blob); });
    const now = new Date();
    const path = `photos/${ymd(now)}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.jpg`;
    const r = await fetch(repoFileUrl(path), { method: 'PUT', headers: { Authorization: `Bearer ${state.cfg.token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Daily photo', content: b64, branch: state.cfg.branch }) });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    mutate({ op: 'set', key: 'dailyPhoto', value: { path, caption: caption || null, date: ymd(now) } }, 'Set daily photo');
    loadPhoto();
  }

  /** Serializable operations, so edits made offline survive a reload and replay on next sync. */
  function applyOp(data, op) {
    if (op.op === 'set') { data.settings = { ...(data.settings || {}), [op.key]: op.value }; return data; }
    const coll = (data[op.coll] = data[op.coll] || []);
    if (op.op === 'add') coll.push(op.item);
    else if (op.op === 'update') { const it = coll.find((x) => x.id === op.id); if (it) Object.assign(it, op.patch); }
    else if (op.op === 'remove') data[op.coll] = coll.filter((x) => x.id !== op.id);
    return data;
  }
  function mutate(op, label) {
    state.data = applyOp(structuredClone(D()), op);
    save(K.data, state.data);
    state.pending.push({ ...op, label });
    save(K.pending, state.pending);
    render();
    scheduleReminders();
    sync();
  }

  let syncing = null;
  function sync() {
    if (!state.cfg?.token) return Promise.resolve();
    if (syncing) { syncing.again = true; return syncing.p; }
    const job = { again: false };
    job.p = (async () => {
      do {
        job.again = false;
        setSync('busy');
        try {
          let { data, sha } = await pull();
          if (state.pending.length) {
            const ops = state.pending.slice();
            for (let attempt = 0; ; attempt++) {
              const next = ops.reduce((d, op) => applyOp(d, op), structuredClone(data));
              const msg = ops.length === 1 ? ops[0].label || 'Update' : `${ops.length} updates from app`;
              try { sha = await push(next, sha, msg); data = next; break; } catch (e) {
                if ((e.status === 409 || e.status === 422) && attempt < 2) { ({ data, sha } = await pull()); continue; }
                throw e;
              }
            }
            state.pending = state.pending.slice(ops.length);
            save(K.pending, state.pending);
          }
          state.data = state.pending.reduce((d, op) => applyOp(d, op), data);
          state.sha = sha;
          save(K.data, state.data); save(K.sha, sha);
          state.lastSync = new Date();
          setSync('ok');
          loadPhoto();
        } catch (e) {
          setSync('err', e.status === 401 ? 'Token rejected' : e.status === 404 ? 'Repo or file not found' : navigator.onLine ? 'Sync failed' : 'Offline');
          if (e.status === 401 && !state.data) renderSetup('That token was rejected. Check it and try again.');
          break;
        }
      } while (job.again);
      syncing = null;
      render();
      scheduleReminders();
    })();
    syncing = job;
    return job.p;
  }
  function setSync(s, msg = '') { state.sync = s; state.syncMsg = msg; const el = $('#sync-line'); if (el) el.outerHTML = syncLine(); }
  const syncLine = () => {
    const txt = state.sync === 'busy' ? 'Syncing…' : state.sync === 'err' ? state.syncMsg : state.lastSync ? `Synced ${fmtTime(state.lastSync)}` : 'Not synced';
    const p = state.pending.length ? ` · ${state.pending.length} pending` : '';
    return `<div class="sync-state" id="sync-line"><span class="sync-dot ${state.sync === 'busy' ? 'busy' : state.sync === 'err' ? 'err' : 'ok'}"></span>${esc(txt + p)}</div>`;
  };

  /* ================= Weather ================= */
  const WX = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog', 51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Showers', 81: 'Showers', 82: 'Storms', 95: 'Thunder', 96: 'Thunder', 99: 'Thunder' };
  async function loadWeather() {
    const h = settings().home;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${h.lat}&longitude=${h.lon}&current=temperature_2m,weather_code&daily=sunset,temperature_2m_max,temperature_2m_min&timezone=${encodeURIComponent(h.tz)}&forecast_days=1`);
      const j = await r.json();
      state.weather = { t: Math.round(j.current.temperature_2m), code: j.current.weather_code, sunset: j.daily.sunset[0].slice(11, 16), hi: Math.round(j.daily.temperature_2m_max[0]), lo: Math.round(j.daily.temperature_2m_min[0]) };
      updateNowBar();
    } catch {
      state.weather = state.weather || { failed: true };
      updateNowBar();
      clearTimeout(loadWeather.retry);
      loadWeather.retry = setTimeout(loadWeather, 60000);
    }
  }
  const cToF = (c) => Math.round(c * 9 / 5 + 32);

  /* ================= City photos (resolved on-device from Wikipedia) ================= */
  const CITY_WIKI = {
    madrid: ['Gran_Vía_(Madrid)', 'Royal_Palace_of_Madrid', 'Puerta_de_Alcalá'],
    lisbon: ['Praça_do_Comércio', 'Alfama', 'Belém_Tower'],
    prague: ['Charles_Bridge', 'Prague_Castle', 'Old_Town_Square'],
    amsterdam: ['Canals_of_Amsterdam', 'Herengracht', 'Prinsengracht'],
    dublin: ["Ha'penny_Bridge", 'Temple_Bar,_Dublin', 'Trinity_College_Dublin'],
    'alpe-dhuez': ["Alpe_d'Huez", 'Oisans'],
  };
  const BAD_IMG = /collage|montage|composite|mosaic|map|flag|locator|logo|coat_of_arms|\.svg/i;
  const cityImgs = load('ms.cityimg2', {});
  localStorage.removeItem('ms.cityimg');
  const canLoad = (url) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth > 0); i.onerror = () => ok(false); i.src = url; setTimeout(() => ok(false), 15000); });
  const cityPending = {};
  function cityImage(trip) {
    const key = trip.city || trip.id;
    const hit = cityImgs[key];
    if (hit && Date.now() - hit.at < 30 * 864e5) return hit;
    if (!trip.wiki && !CITY_WIKI[key] && /TBD/i.test(trip.place || '')) return null;
    if (!cityPending[key]) cityPending[key] = resolveCity(key, trip.wiki ? [trip.wiki] : CITY_WIKI[key] || [(trip.place || trip.name || '').split(',')[0].trim().replace(/ /g, '_')]);
    return hit || null;
  }
  async function resolveCity(key, titles) {
    for (const t of titles) {
      if (!t) continue;
      try {
        const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`);
        if (!r.ok) continue;
        const j = await r.json();
        const src = j.originalimage?.source, th = j.thumbnail?.source;
        if (!src || BAD_IMG.test(src) || (j.originalimage.width < j.originalimage.height)) continue;
        const candidates = [];
        if (th && /\/\d+px-/.test(th) && j.originalimage.width > 1280) candidates.push(th.replace(/\/\d+px-/, '/1280px-'));
        if (th && /\/\d+px-/.test(th) && j.originalimage.width > 960) candidates.push(th.replace(/\/\d+px-/, '/960px-'));
        candidates.push(src);
        if (th) candidates.push(th);
        let url = null;
        for (const c of candidates) if (await canLoad(c)) { url = c; break; }
        if (!url) continue;
        cityImgs[key] = { url, page: j.content_urls?.desktop?.page || '', title: j.title, at: Date.now() };
        save('ms.cityimg2', cityImgs);
        document.querySelectorAll(`[data-cityimg="${CSS.escape(key)}"]`).forEach((el) => { el.style.backgroundImage = `url("${url}")`; if (!el.querySelector('.trip-credit')) el.insertAdjacentHTML('beforeend', `<a class="trip-credit" href="${esc(cityImgs[key].page)}" target="_blank" rel="noopener">Photo: Wikipedia</a>`); });
        return;
      } catch { /* try next */ }
    }
  }

  /* ================= Rendering helpers ================= */
  const catBar = (cat) => `<span class="bar c-${esc(cat)}"></span>`;
  function occRow(o, { showDate = false } = {}) {
    const time = o.allDay ? 'All day' : fmtTime(o.start);
    const away = !o.allDay && o.tz && o.tz !== DEVICE_TZ ? `${fmtIn(o.start, o.tz)} ${tzCity(o.tz)} time` : '';
    const meta = [showDate ? fmtDay(o.start) : '', away, CATS[o.category] || '', o.location].filter(Boolean).join(' · ');
    const multi = o.end && dayDiff(o.start, o.end) > 0 ? `until ${fmtShort(o.end)}` : o.end && !o.allDay ? `– ${fmtTime(o.end)}` : '';
    return `<li class="row clickable" data-action="open-occ" data-type="${o.src.type}" data-id="${esc(o.src.id)}">
      ${catBar(o.category)}<div class="row-time">${esc(time)}</div>
      <div class="row-main"><div class="row-title">${esc(o.title)}</div>${meta ? `<div class="row-meta">${esc(meta)}</div>` : ''}</div>
      ${multi ? `<div class="row-right">${esc(multi)}</div>` : ''}</li>`;
  }
  function todoRow(t) {
    const due = parse(t.due);
    const n = due ? dayDiff(new Date(), due) : null;
    return `<li class="row ${t.done ? 'done' : ''}">
      <button class="check ${t.done ? 'on' : ''}" data-action="toggle-todo" data-id="${esc(t.id)}" aria-label="Done"></button>
      <div class="row-main clickable" data-action="edit-todo" data-id="${esc(t.id)}" style="cursor:pointer"><div class="row-title">${esc(t.text)}</div>
      ${t.category && t.category !== 'general' ? `<div class="row-meta">${esc(CATS[t.category] || t.category)}</div>` : ''}</div>
      ${due ? `<div class="row-right ${n < 0 && !t.done ? 'due-late' : ''}">${esc(n <= 1 && n >= -1 ? rel(n) : fmtShort(due))}</div>` : ''}</li>`;
  }
  function reminderRow(r) {
    return `<li class="row ${r.done ? 'done' : ''}">
      <button class="check ${r.done ? 'on' : ''}" data-action="toggle-reminder" data-id="${esc(r.id)}" aria-label="Done"></button>
      <div class="row-main clickable" data-action="edit-reminder" data-id="${esc(r.id)}" style="cursor:pointer"><div class="row-title">${esc(r.text)}</div>
      ${r.notes ? `<div class="row-meta">${esc(r.notes)}</div>` : ''}</div></li>`;
  }
  function callRow(c) {
    const w = parse(c.when);
    return `<li class="row ${c.done ? 'done' : ''}">
      <button class="check ${c.done ? 'on' : ''}" data-action="toggle-call" data-id="${esc(c.id)}" aria-label="Done"></button>
      <div class="row-main clickable" data-action="edit-call" data-id="${esc(c.id)}" style="cursor:pointer"><div class="row-title">${esc(c.who)}</div>
      ${c.notes ? `<div class="row-meta">${esc(c.notes)}</div>` : ''}</div>
      ${w ? `<div class="row-right">${esc(fmtDay(w))}${/T/.test(c.when) ? ' · ' + esc(fmtTime(w)) : ''}</div>` : ''}</li>`;
  }
  const empty = (txt) => `<div class="empty">${txt}</div>`;
  function heroHeader(eyebrow, title, sub) {
    const ph = settings().dailyPhoto;
    if (!ph?.path) return header(eyebrow, title, sub) + `<div style="margin:-12px 0 20px"><button class="btn-link" data-action="photo">Add today's photo</button></div>`;
    const url = state.photo?.path === ph.path ? state.photo.url : '';
    return `<section class="hero">
      <div class="hero-img" id="hero-img" style="${url ? `background-image:url('${url}')` : ''}"></div>
      <div class="hero-shade"></div>
      <div class="hero-text"><div class="eyebrow">${esc(eyebrow)}</div><h1 class="page">${esc(title)}</h1><p class="sub">${sub}</p>
        ${ph.caption ? `<div class="hero-cap">${esc(ph.caption)}</div>` : ''}</div>
      <button class="hero-btn" data-action="photo" aria-label="Change photo">Change photo</button>
    </section>`;
  }
  const header = (eyebrow, title, sub) => `<div class="eyebrow">${esc(eyebrow)}</div><h1 class="page">${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : '<div style="height:20px"></div>'}`;

  function tripsSorted() {
    const today = startOfDay(new Date());
    return (D().trips || []).slice().map((t) => ({ ...t, s: parse(t.start), e: parse(t.end) }))
      .filter((t) => !t.s || (t.e || t.s) >= today)
      .sort((a, b) => (a.s && b.s ? a.s - b.s : a.s ? -1 : b.s ? 1 : 0));
  }

  /* ================= Right-now bar ================= */
  function nowBar() {
    return `<div class="now-bar" id="now-bar">${nowBarInner()}</div>`;
  }
  function nowBarInner() {
    const s = settings();
    const w = state.weather;
    const now = new Date();
    const upcoming = occurrences(now, addDays(now, 14));
    const next = upcoming.find((o) => !o.allDay && o.start > now) || upcoming.find((o) => o.allDay && o.start >= addDays(startOfDay(now), 1));
    const nextTrip = tripsSorted().find((t) => t.s && t.s >= startOfDay(now));
    let nextHtml = '<small>Nothing scheduled</small>';
    if (next) nextHtml = `${esc(next.title)} <small>· ${next.allDay ? esc(rel(dayDiff(now, next.start))) : 'in ' + esc(countdown(next.start - now))}</small>`;
    else if (nextTrip) nextHtml = `${esc(nextTrip.name)} <small>· ${esc(rel(dayDiff(now, nextTrip.s)))}</small>`;
    return `
      <div class="now-cell"><div class="now-label"><span class="live-dot"></span>${esc(s.home.city || 'Madrid')}</div><div class="now-value num">${esc(tzTime(s.home.tz))}</div></div>
      ${(s.extraClocks || []).map((c) => `<div class="now-cell"><div class="now-label">${esc(c.label)}</div><div class="now-value num">${esc(tzTime(c.tz))}</div></div>`).join('')}
      <div class="now-cell"><div class="now-label">${esc(s.secondaryClock.label)}</div><div class="now-value num">${esc(tzTime(s.secondaryClock.tz))}</div></div>
      <div class="now-cell"><div class="now-label">Sunset</div><div class="now-value num">${w && !w.failed ? esc(fmtTime(parse(`2000-01-01T${w.sunset}`))) : '<small>—</small>'}</div></div>
      <div class="now-cell now-wx"><div class="now-label">${esc(s.home.city || 'Madrid')} weather</div><div class="now-value">${w && !w.failed ? `${w.t}°C <small>${cToF(w.t)}°F · ${esc(WX[w.code] || '')} · H ${w.hi}° L ${w.lo}°</small>` : `<small>${w?.failed ? 'Unavailable' : 'Loading…'}</small>`}</div></div>
      <div class="now-cell"><div class="now-label">Next up</div><div class="now-value">${nextHtml}</div></div>`;
  }
  function updateNowBar() { const el = $('#now-bar'); if (el) el.innerHTML = nowBarInner(); }

  /* ================= Pages ================= */
  const pages = {
    today() {
      const now = new Date();
      const today = startOfDay(now);
      const todays = occurrences(today, addDays(today, 1));
      const week = occurrences(addDays(today, 1), addDays(today, 8));
      const todos = (D().todos || []).filter((t) => !t.done).sort((a, b) => (a.due || '9') .localeCompare(b.due || '9'));
      const calls = (D().calls || []).filter((c) => !c.done);
      const trips = tripsSorted();
      const nextTrip = trips.find((t) => t.s);
      const h = now.getHours();
      const greet = h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
      const name = settings().owner ? `, ${settings().owner}` : '';
      const subBits = [
        `${todays.length || 'Nothing'} on today`,
        `${todos.length} open to-do${todos.length === 1 ? '' : 's'}`,
        nextTrip ? `next trip <strong style="color:var(--text)">${esc(nextTrip.name)}</strong> ${rel(dayDiff(now, nextTrip.s))}` : '',
      ].filter(Boolean).join(' · ');
      return `
        ${heroHeader(`${greet}${name}`, now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), subBits)}
        ${nowBar()}
        <div class="grid">
          <div class="span-7 stack">
            <section class="card flush"><div style="padding:16px 18px 4px"><h2 class="sec">Today<button class="link" data-action="add" data-date="${ymd(today)}">Add</button></h2></div>
              <ul class="list">${todays.map((o) => occRow(o)).join('') || empty('Nothing scheduled today.')}</ul></section>
            <section class="card flush"><div style="padding:16px 18px 4px"><h2 class="sec">Next 7 days<button class="link" data-action="tab" data-tab="calendar">Calendar</button></h2></div>
              <ul class="list">${week.map((o) => occRow(o, { showDate: true })).join('') || empty('A clear week.')}</ul></section>
          </div>
          <div class="span-5 stack">
            <section class="card"><h2 class="sec">Reminders</h2>
              <form class="inline-add" data-form="reminder-quick" style="margin-bottom:6px"><input class="input" name="text" placeholder="Add a reminder…" autocomplete="off"><button class="btn ghost">Add</button></form>
              <ul class="list">${(D().reminders || []).filter((r) => !r.done).map(reminderRow).join('') || empty('No reminders.')}</ul></section>
            <section class="card"><h2 class="sec">To-dos<button class="link" data-action="tab" data-tab="todos">All</button></h2>
              <ul class="list">${todos.slice(0, 6).map(todoRow).join('') || empty('All clear.')}</ul></section>
            <section class="card"><h2 class="sec">Trips<button class="link" data-action="tab" data-tab="travel">All</button></h2>
              <ul class="list">${trips.slice(0, 5).map((t) => `<li class="row clickable" data-action="edit-trip" data-id="${esc(t.id)}">${catBar('travel')}
                <div class="row-main"><div class="row-title">${esc(t.name)}</div><div class="row-meta">${t.s ? esc(fmtDay(t.s)) + (t.tentative ? ' · tentative' : '') : 'Dates TBD'}</div></div>
                <div class="row-right">${t.s ? esc(rel(dayDiff(now, t.s))) : ''}</div></li>`).join('') || empty('No trips yet.')}</ul></section>
            ${calls.length ? `<section class="card"><h2 class="sec">Calls<button class="link" data-action="tab" data-tab="calls">All</button></h2><ul class="list">${calls.slice(0, 4).map(callRow).join('')}</ul></section>` : ''}
          </div>
        </div>`;
    },

    calendar() {
      const today = startOfDay(new Date());
      const m = state.calMonth || new Date(today.getFullYear(), today.getMonth(), 1);
      state.calMonth = m;
      const sel = state.calSelected ? parse(state.calSelected) : today;
      const gridStart = addDays(m, -((m.getDay() + 6) % 7)); // Monday start
      const gridEnd = addDays(gridStart, 42);
      const occ = occurrences(gridStart, gridEnd);
      let cells = '';
      for (let i = 0; i < 42; i++) {
        const d = addDays(gridStart, i);
        const items = occ.filter((o) => onDay(o, d));
        cells += `<div class="cal-day ${d.getMonth() !== m.getMonth() ? 'other' : ''} ${ymd(d) === ymd(today) ? 'today' : ''} ${ymd(d) === ymd(sel) ? 'selected' : ''}" data-action="cal-select" data-date="${ymd(d)}">
          <div class="cal-num">${d.getDate()}</div>
          ${items.slice(0, 3).map((o) => `<div class="cal-ev c-${esc(o.category)}">${o.allDay ? '' : esc(fmtTime(o.start).replace(':00', '').replace(' ', '').toLowerCase()) + ' '}${esc(o.title)}</div>`).join('')}
          ${items.length > 3 ? `<div class="cal-more">+${items.length - 3} more</div>` : ''}
          <div class="cal-dotrow">${items.slice(0, 4).map((o) => `<i class="c-${esc(o.category)}"></i>`).join('')}</div></div>`;
      }
      const dayItems = occurrences(sel, addDays(sel, 1));
      return `
        ${header('Calendar', m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }))}
        <div class="cal-head"><div class="cal-title"></div>
          <button class="btn ghost" data-action="cal-move" data-d="-1">‹</button>
          <button class="btn ghost" data-action="cal-today">Today</button>
          <button class="btn ghost" data-action="cal-move" data-d="1">›</button></div>
        <div class="cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => `<div class="cal-dow">${x}</div>`).join('')}${cells}</div>
        <section class="card flush" style="margin-top:20px"><div style="padding:16px 18px 4px"><h2 class="sec">${esc(fmtDay(sel, { weekday: 'long' }))}<button class="link" data-action="add" data-date="${ymd(sel)}">Add</button></h2></div>
          <ul class="list">${dayItems.map((o) => occRow(o)).join('') || empty('Nothing on this day.')}</ul></section>
        ${legend()}`;
    },

    classes() {
      const data = D();
      const term = (data.terms || [])[0];
      const classes = data.classes || [];
      const ts = parse(term?.start), te = parse(term?.end);
      const now = new Date();
      const byDay = [1, 2, 3, 4, 5].map((d) => classes.filter((c) => normDays(c.days).includes(d)).sort((a, b) => (a.start || '').localeCompare(b.start || '')));
      const deadlines = occurrences(startOfDay(now), addDays(now, 60)).filter((o) => o.category === 'classes' && o.src.type === 'event');
      return `
        ${header('Classes', term?.name || 'Classes', term ? (ts && te ? `${esc(fmtDay(ts))} – ${esc(fmtDay(te))} · ${now < ts ? `starts ${rel(dayDiff(now, ts))}` : now <= te ? `week ${Math.floor(dayDiff(ts, now) / 7) + 1}` : 'finished'}` : esc(term.notes || 'Program dates pending.')) : '')}
        <div class="grid">
          <section class="card span-12"><h2 class="sec">Weekly timetable</h2>
            ${classes.length ? `<div class="tt">${byDay.map((list, i) => `<div class="tt-col"><h3>${DOW[i + 1]}</h3>${list.map((c) => `<div class="tt-item"><b>${esc(c.code || c.name)}</b><span>${esc(c.start || '')}${c.end ? '–' + esc(c.end) : ''}${c.room ? ' · ' + esc(c.room) : ''}</span></div>`).join('') || '<div class="hint" style="color:var(--faint)">—</div>'}</div>`).join('')}</div>`
              : empty('No classes yet. Send Claude your Spring 2027 schedule from MySlice (a screenshot works) and it will appear here and in the calendar.')}
          </section>
          ${classes.length ? `<section class="card flush span-12"><ul class="list">${classes.map((c) => `<li class="row">${catBar('classes')}<div class="row-main"><div class="row-title">${esc(c.code ? c.code + ' · ' : '')}${esc(c.name)}</div><div class="row-meta">${esc([normDays(c.days).map((d) => DOW[d]).join(' '), c.start && `${c.start}–${c.end || ''}`, c.room, c.instructor].filter(Boolean).join(' · '))}</div></div></li>`).join('')}</ul></section>` : ''}
          <section class="card span-6"><h2 class="sec">Deadlines</h2><ul class="list">${deadlines.map((o) => occRow(o, { showDate: true })).join('') || empty('No deadlines yet. Fills in once Blackboard is connected.')}</ul></section>
          <section class="card span-6"><h2 class="sec">Grades</h2>${empty('Appears once your courses open on Blackboard.')}</section>
        </div>`;
    },

    travel() {
      const now = new Date();
      const trips = tripsSorted();
      const dated = trips.filter((t) => t.s);
      const next = dated[0];
      const card = (t) => {
        const n = t.s ? dayDiff(now, t.s) : null;
        const nights = t.s && t.e ? dayDiff(t.s, t.e) : null;
        const yy = (d) => `${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
        const gf = `https://www.google.com/travel/flights?q=${encodeURIComponent(`Flights from Madrid to ${t.place}${t.start ? ` on ${t.start}` : ''}${t.end ? ` returning ${t.end}` : ''}`)}`;
        const sky = t.iata ? `https://www.skyscanner.net/transport/flights/mad/${t.iata.toLowerCase()}/${t.s ? yy(t.s) + '/' : ''}${t.s && t.e ? yy(t.e) + '/' : ''}` : null;
        const ci = t.image ? { url: t.image } : cityImage(t);
        return `<article class="trip">
          <div class="trip-img" data-cityimg="${esc(t.city || t.id)}" style="${ci ? `background-image:url('${esc(ci.url)}')` : ''}">${ci?.page ? `<a class="trip-credit" href="${esc(ci.page)}" target="_blank" rel="noopener">Photo: Wikipedia</a>` : ''}</div>
          <div class="trip-top"><div class="trip-name">${esc(t.name)}</div>${n !== null ? `<div class="trip-count">${n <= 0 ? 'Now' : esc(rel(n))}</div>` : ''}</div>
          <div class="trip-place">${esc(t.place || '')}</div>
          <div class="trip-dates ${t.s ? '' : 'tbd'}">${t.s ? `${esc(fmtDay(t.s))}${t.e ? ' – ' + esc(fmtDay(t.e)) : ''}${nights ? ` · ${nights} night${nights === 1 ? '' : 's'}` : ''}${t.tentative ? ' · tentative' : ''}` : 'Dates TBD'}</div>
          ${t.lodging ? `<div class="trip-notes">Staying: ${esc(t.lodging)}</div>` : ''}
          ${t.notes ? `<div class="trip-notes">${esc(t.notes)}</div>` : ''}
          <div class="links">
            <a class="btn-link" href="${gf}" target="_blank" rel="noopener">Flights · Google</a>
            ${sky ? `<a class="btn-link" href="${sky}" target="_blank" rel="noopener">Skyscanner</a>` : ''}
            <a class="btn-link" href="https://www.omio.com/" target="_blank" rel="noopener">Trains · Omio</a>
            <button class="btn-link" data-action="edit-trip" data-id="${esc(t.id)}">Edit</button>
          </div></article>`;
      };
      return `
        ${header('Travel', 'Trips', `Based at ${esc(settings().home.name)}`)}
        <div class="stats">
          <div class="stat"><div class="stat-value">${trips.length}</div><div class="stat-label">Trips planned</div></div>
          <div class="stat"><div class="stat-value red">${next ? Math.max(0, dayDiff(now, next.s)) : '—'}</div><div class="stat-label">${next ? `Days to ${esc(next.name)}` : 'No dated trips'}</div></div>
          <div class="stat"><div class="stat-value">${trips.length - dated.length}</div><div class="stat-label">Need dates</div></div>
        </div>
        <div class="trips">${trips.map(card).join('') || empty('No trips yet.')}</div>
        <p class="hint" style="margin-top:18px">Live fare tracking comes next. For now each trip links straight to current fares.</p>
        <div style="margin-top:12px"><button class="btn ghost" data-action="add-trip">Add trip</button></div>`;
    },


    nightlife() {
      const now = new Date();
      const nights = occurrences(startOfDay(now), addDays(now, 180)).filter((o) => o.category === 'nightlife');
      return `
        ${header('Nightlife', 'Nights out', 'Reservations, clubs, festivals')}
        <div class="grid">
          <section class="card flush span-8"><div style="padding:16px 18px 4px"><h2 class="sec">Coming up<button class="link" data-action="add" data-cat="nightlife">Add</button></h2></div>
            <ul class="list">${nights.map((o) => occRow(o, { showDate: true })).join('') || empty('Nothing booked yet.')}</ul></section>
          <section class="card span-4"><h2 class="sec">What's on in Madrid</h2>
            <div class="links" style="padding-top:0">${NIGHTLIFE_LINKS.map(([n, u]) => `<a class="btn-link" href="${u}" target="_blank" rel="noopener">${esc(n)}</a>`).join('')}</div>
            <p class="hint" style="margin:14px 0 0">Daily DJ and club listings arrive in a later update.</p></section>
        </div>`;
    },
    gym() { return categoryPage('gym', 'Gym', 'Training', 'session'); },

    todos() {
      const all = D().todos || [];
      const today = startOfDay(new Date());
      const open = all.filter((t) => !t.done);
      const groups = [
        ['Overdue', open.filter((t) => parse(t.due) && parse(t.due) < today)],
        ['Today', open.filter((t) => t.due === ymd(today))],
        ['Upcoming', open.filter((t) => parse(t.due) && parse(t.due) > today).sort((a, b) => a.due.localeCompare(b.due))],
        ['Anytime', open.filter((t) => !t.due)],
      ].filter(([, l]) => l.length);
      const done = all.filter((t) => t.done).slice(-10).reverse();
      return `
        ${header('To-dos', 'To-dos', `${open.length} open`)}
        <form class="inline-add" data-form="todo-quick"><input class="input" name="text" placeholder="Add a to-do…" autocomplete="off"><input class="input" name="due" type="date" style="max-width:170px"><button class="btn">Add</button></form>
        ${groups.map(([name, list]) => `<section class="card" style="margin-bottom:16px"><h2 class="sec">${name}</h2><ul class="list">${list.map(todoRow).join('')}</ul></section>`).join('') || `<section class="card">${empty('All clear.')}</section>`}
        ${done.length ? `<section class="card"><h2 class="sec">Done</h2><ul class="list">${done.map(todoRow).join('')}</ul></section>` : ''}`;
    },

    calls() {
      const all = D().calls || [];
      const open = all.filter((c) => !c.done).sort((a, b) => (a.when || '9').localeCompare(b.when || '9'));
      const done = all.filter((c) => c.done).slice(-10).reverse();
      return `
        ${header('Calls', 'Calls', `${open.length} to make`)}
        <form class="inline-add" data-form="call-quick"><input class="input" name="who" placeholder="Who to call…" autocomplete="off"><input class="input" name="when" type="datetime-local" style="max-width:220px"><button class="btn">Add</button></form>
        <section class="card" style="margin-bottom:16px"><ul class="list">${open.map(callRow).join('') || empty('No calls to make.')}</ul></section>
        ${done.length ? `<section class="card"><h2 class="sec">Done</h2><ul class="list">${done.map(callRow).join('')}</ul></section>` : ''}`;
    },
  };

  function categoryPage(cat, title, sub, noun) {
    const now = new Date();
    const today = startOfDay(now);
    const weekStart = addDays(today, -((today.getDay() + 6) % 7));
    const thisWeek = occurrences(weekStart, addDays(weekStart, 7)).filter((o) => o.category === cat);
    const month = occurrences(new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 1)).filter((o) => o.category === cat);
    const upcoming = occurrences(now, addDays(now, 60)).filter((o) => o.category === cat);
    const hours = thisWeek.reduce((s, o) => s + (o.end && !o.allDay ? (o.end - o.start) / 3600000 : 0), 0);
    const next = upcoming[0];
    return `
      ${header(title, sub)}
      <div class="stats">
        <div class="stat"><div class="stat-value">${thisWeek.length}</div><div class="stat-label">${noun}s this week</div></div>
        ${cat === 'work' ? `<div class="stat"><div class="stat-value">${hours ? hours.toFixed(hours % 1 ? 1 : 0) : 0}</div><div class="stat-label">Hours this week</div></div>` : `<div class="stat"><div class="stat-value">${month.length}</div><div class="stat-label">${noun}s this month</div></div>`}
        <div class="stat"><div class="stat-value red">${next ? esc(next.allDay ? fmtShort(next.start) : countdown(next.start - now)) : '—'}</div><div class="stat-label">Next ${noun}</div></div>
      </div>
      <section class="card flush"><div style="padding:16px 18px 4px"><h2 class="sec">Upcoming<button class="link" data-action="add" data-cat="${cat}">Add ${noun}</button></h2></div>
        <ul class="list">${upcoming.map((o) => occRow(o, { showDate: true })).join('') || empty(`No ${noun}s scheduled. Tap + or tell Claude, e.g. “${cat === 'work' ? 'add a shift Tue 5–9pm' : 'gym Mon/Wed/Fri 8am'}”.`)}</ul></section>`;
  }

  const legend = () => `<div class="hint" style="display:flex;flex-wrap:wrap;gap:14px;margin-top:14px">${['classes', 'travel', 'nightlife', 'gym', 'calls', 'general'].map((c) => `<span><i class="swatch c-${c}"></i> ${CATS[c]}</span>`).join('')}</div>`;

  /* ================= Shell ================= */
  function renderShell() {
    const counts = { todos: (D().todos || []).filter((t) => !t.done).length, calls: (D().calls || []).filter((c) => !c.done).length };
    $('#sidebar').innerHTML = `
      <div class="brand"><span class="brand-mark"></span><span class="brand-name">Master Schedule</span></div>
      ${TABS.map((t) => `<button class="nav-item ${state.tab === t.id ? 'active' : ''}" data-action="tab" data-tab="${t.id}"><span class="nav-dot"></span>${t.label}${counts[t.id] ? `<span class="nav-count">${counts[t.id]}</span>` : ''}</button>`).join('')}
      <div class="sidebar-foot">${syncLine()}<button class="nav-item" style="padding:4px 0" data-action="settings">Settings</button></div>`;
    $('#tabbar').innerHTML = MOBILE_TABS.map((id) => {
      const t = TABS.find((x) => x.id === id) || { id: 'more', label: 'More' };
      const active = id === 'more' ? !MOBILE_TABS.includes(state.tab) : state.tab === id;
      return `<button class="tab ${active ? 'active' : ''}" data-action="${id === 'more' ? 'more' : 'tab'}" data-tab="${id}"><span class="tab-ico"></span>${t.label}</button>`;
    }).join('');
  }
  function render() {
    if (!state.cfg?.token) return renderSetup();
    document.body.classList.remove('setup-mode');
    $('#fab').style.display = '';
    renderShell();
    const fn = pages[state.tab] || pages.today;
    $('#main').innerHTML = fn();
  }
  function renderSetup(error) {
    $('#sidebar').innerHTML = ''; $('#tabbar').innerHTML = ''; $('#fab').style.display = 'none';
    const c = state.cfg || DEFAULT_REPO;
    $('#main').innerHTML = `
      <div class="setup">
        <div class="eyebrow">Master Schedule</div>
        <h1 class="page">Connect your schedule</h1>
        <p class="sub">Your events live in your private GitHub repo. Paste an access token once on this device and the app reads and saves there.</p>
        ${error ? `<div class="banner">${esc(error)}</div>` : ''}
        <section class="card" style="margin-bottom:20px"><h2 class="sec">Create the token (one time)</h2>
          <ol>
            <li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener"><b>github.com → new fine-grained token</b></a>.</li>
            <li>Name it <b>Master Schedule</b>, set Expiration to <b>Custom → a year out</b>.</li>
            <li>Repository access: <b>Only select repositories → ${esc(c.repo)}</b>.</li>
            <li>Permissions → Repository → <b>Contents: Read and write</b>.</li>
            <li><b>Generate token</b>, copy it, paste it below.</li>
          </ol></section>
        <form data-form="setup">
          <div class="field"><label>Access token</label><input class="input" name="token" type="password" placeholder="github_pat_…" autocomplete="off" required></div>
          <details style="margin-bottom:14px"><summary class="hint" style="cursor:pointer">Advanced</summary>
            <div class="field-row" style="margin-top:12px"><div class="field"><label>Owner</label><input class="input" name="owner" value="${esc(c.owner)}"></div><div class="field"><label>Repo</label><input class="input" name="repo" value="${esc(c.repo)}"></div></div>
            <div class="field-row"><div class="field"><label>File</label><input class="input" name="path" value="${esc(c.path)}"></div><div class="field"><label>Branch</label><input class="input" name="branch" value="${esc(c.branch)}"></div></div>
          </details>
          <button class="btn red" style="width:100%">Connect</button>
        </form>
        <p class="hint" style="margin-top:16px">The token stays on this device only. If a device is lost, delete the token on GitHub and make a new one.</p>
      </div>`;
  }

  /* ================= Modals ================= */
  function modal(html, onMount) {
    $('#modal-root').innerHTML = `<div class="scrim" data-action="close-modal-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
    const first = $('#modal-root input:not([type=hidden]), #modal-root select, #modal-root textarea');
    if (first && !matchMedia('(max-width: 860px)').matches) first.focus();
    onMount && onMount($('#modal-root .modal'));
  }
  const closeModal = () => { $('#modal-root').innerHTML = ''; };
  const opt = (v, l, sel) => `<option value="${esc(v)}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  const catSelect = (sel) => `<select class="select input" name="category">${Object.entries(CATS).filter(([k]) => k !== 'calls').map(([k, l]) => opt(k, l, sel)).join('')}</select>`;

  function eventForm(e = {}) {
    const s = parse(e.start);
    const en = parse(e.end);
    const allDay = e.id ? !!e.allDay || !/T/.test(e.start || '') : false;
    const reminders = [['', 'Default'], ['0', 'None'], ['10', '10 min before'], ['30', '30 min before'], ['60', '1 hour before'], ['120', '2 hours before'], ['1440', '1 day before']];
    return `
      <div class="field"><label>Title</label><input class="input" name="title" value="${esc(e.title || '')}" required placeholder="What's happening?"></div>
      <div class="field-row"><div class="field"><label>Category</label>${catSelect(e.category || 'general')}</div>
        <div class="field"><label>Date</label><input class="input" type="date" name="date" value="${s ? ymd(s) : esc(e._date || ymd(new Date()))}" required></div></div>
      <label class="toggle"><input type="checkbox" name="allDay" ${allDay ? 'checked' : ''}> All day</label>
      <div class="field-row" data-timed><div class="field"><label>Start</label><input class="input" type="time" name="startTime" value="${s && !allDay ? `${pad(s.getHours())}:${pad(s.getMinutes())}` : ''}"></div>
        <div class="field"><label>End</label><input class="input" type="time" name="endTime" value="${en && !allDay ? `${pad(en.getHours())}:${pad(en.getMinutes())}` : ''}"></div></div>
      <div class="field" data-allday><label>Last day (optional)</label><input class="input" type="date" name="endDate" value="${en && allDay ? ymd(en) : ''}"></div>
      <div class="field"><label>Location</label><input class="input" name="location" value="${esc(e.location || '')}"></div>
      <div class="field-row"><div class="field"><label>Repeat</label><select class="select input" name="repeat">${opt('', 'Never', e.repeat?.freq || '')}${opt('weekly', 'Weekly', e.repeat?.freq || '')}${opt('daily', 'Daily', e.repeat?.freq || '')}</select></div>
        <div class="field"><label>Repeat until</label><input class="input" type="date" name="until" value="${esc(e.repeat?.until || '')}"></div></div>
      <div class="field"><label>Reminder</label><select class="select input" name="remind">${reminders.map(([v, l]) => opt(v, l, e.remind ?? '')).join('')}</select></div>
      <div class="field"><label>Notes</label><textarea class="input" name="notes" rows="2">${esc(e.notes || '')}</textarea></div>`;
  }
  function wireEventForm(root) {
    const sync = () => {
      const ad = root.querySelector('[name=allDay]').checked;
      root.querySelector('[data-timed]').style.display = ad ? 'none' : '';
      root.querySelector('[data-allday]').style.display = ad ? '' : 'none';
    };
    root.querySelector('[name=allDay]').addEventListener('change', sync);
    sync();
  }
  function readEventForm(f) {
    const v = Object.fromEntries(new FormData(f));
    const allDay = !!v.allDay || !v.startTime;
    const ev = {
      title: v.title.trim(), category: v.category, allDay,
      start: allDay ? v.date : `${v.date}T${v.startTime}`,
      end: allDay ? (v.endDate && v.endDate > v.date ? v.endDate : null) : (v.endTime ? `${v.date}T${v.endTime}` : null),
      location: v.location.trim() || undefined, notes: v.notes.trim() || undefined,
    };
    if (v.repeat) ev.repeat = { freq: v.repeat, days: v.repeat === 'weekly' ? [parse(v.date).getDay()] : undefined, until: v.until || undefined };
    else ev.repeat = undefined;
    ev.remind = v.remind === '' ? undefined : Number(v.remind);
    return JSON.parse(JSON.stringify(ev));
  }

  function openAdd({ date, cat, kind = 'event' } = {}) {
    const body = (k) => k === 'event' ? eventForm({ _date: date, category: cat })
      : k === 'reminder' ? `<div class="field"><label>Reminder</label><input class="input" name="text" required></div>
          <div class="field"><label>Notes (optional)</label><input class="input" name="notes"></div>`
      : k === 'todo' ? `<div class="field"><label>To-do</label><input class="input" name="text" required></div>
          <div class="field-row"><div class="field"><label>Due</label><input class="input" type="date" name="due" value="${esc(date || '')}"></div><div class="field"><label>Area</label>${catSelect(cat || 'general')}</div></div>`
      : `<div class="field"><label>Who</label><input class="input" name="who" required></div>
          <div class="field"><label>When (optional)</label><input class="input" type="datetime-local" name="when" value="${date ? date + 'T12:00' : ''}"></div>
          <div class="field"><label>Notes</label><input class="input" name="notes"></div>`;
    const draw = (k) => modal(`<h3>Add</h3>
      <div class="seg">${[['event', 'Event'], ['todo', 'To-do'], ['reminder', 'Reminder'], ['call', 'Call']].map(([v, l]) => `<button type="button" class="${k === v ? 'on' : ''}" data-kind="${v}">${l}</button>`).join('')}</div>
      <form data-form="add-${k}">${body(k)}<div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Add</button></div></form>`,
      (root) => {
        root.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => draw(b.dataset.kind)));
        if (k === 'event') wireEventForm(root);
      });
    draw(kind);
  }

  function openEvent(id) {
    const e = (D().events || []).find((x) => x.id === id);
    if (!e) return;
    modal(`<h3>Edit event</h3><form data-form="edit-event" data-id="${esc(id)}">${eventForm(e)}
      <div class="modal-actions"><button type="button" class="btn danger" data-action="delete" data-coll="events" data-id="${esc(id)}">Delete</button><span class="spacer"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Save</button></div></form>`, wireEventForm);
  }
  function openClass(id) {
    const c = (D().classes || []).find((x) => x.id === id);
    if (!c) return;
    modal(`<h3>${esc(c.code ? c.code + ' · ' : '')}${esc(c.name)}</h3>
      <ul class="list">${[['Days', normDays(c.days).map((d) => DOW[d]).join(', ')], ['Time', `${c.start || ''}–${c.end || ''}`], ['Room', c.room], ['Instructor', c.instructor]].filter(([, v]) => v).map(([k, v]) => `<li class="row"><div class="row-time">${k}</div><div class="row-main">${esc(v)}</div></li>`).join('')}</ul>
      <p class="hint">Class details come from your MySlice schedule. Ask Claude to change them.</p>
      <div class="modal-actions"><button class="btn ghost" data-action="close-modal">Close</button></div>`);
  }
  function openTrip(id) {
    const t = id ? (D().trips || []).find((x) => x.id === id) : {};
    if (id && !t) return;
    modal(`<h3>${id ? 'Edit trip' : 'Add trip'}</h3><form data-form="trip" data-id="${esc(id || '')}">
      <div class="field-row"><div class="field"><label>Name</label><input class="input" name="name" value="${esc(t.name || '')}" required></div>
        <div class="field"><label>Place</label><input class="input" name="place" value="${esc(t.place || '')}"></div></div>
      <div class="field-row"><div class="field"><label>Start</label><input class="input" type="date" name="start" value="${esc(t.start || '')}"></div>
        <div class="field"><label>End</label><input class="input" type="date" name="end" value="${esc(t.end || '')}"></div></div>
      <div class="field-row"><div class="field"><label>Airport code</label><input class="input" name="iata" maxlength="3" value="${esc(t.iata || '')}" placeholder="e.g. LIS"></div>
        <div class="field"><label>Staying at</label><input class="input" name="lodging" value="${esc(t.lodging || '')}"></div></div>
      <label class="toggle"><input type="checkbox" name="tentative" ${t.tentative ? 'checked' : ''}> Dates are tentative</label>
      <div class="field"><label>Notes</label><textarea class="input" name="notes" rows="2">${esc(t.notes || '')}</textarea></div>
      <div class="modal-actions">${id ? `<button type="button" class="btn danger" data-action="delete" data-coll="trips" data-id="${esc(id)}">Delete</button>` : ''}<span class="spacer"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Save</button></div></form>`);
  }
  function openTodo(id) {
    const t = (D().todos || []).find((x) => x.id === id);
    if (!t) return;
    modal(`<h3>To-do</h3><form data-form="edit-todo" data-id="${esc(id)}">
      <div class="field"><label>To-do</label><input class="input" name="text" value="${esc(t.text)}" required></div>
      <div class="field-row"><div class="field"><label>Due</label><input class="input" type="date" name="due" value="${esc(t.due || '')}"></div><div class="field"><label>Area</label>${catSelect(t.category || 'general')}</div></div>
      <div class="modal-actions"><button type="button" class="btn danger" data-action="delete" data-coll="todos" data-id="${esc(id)}">Delete</button><span class="spacer"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Save</button></div></form>`);
  }
  function openCall(id) {
    const c = (D().calls || []).find((x) => x.id === id);
    if (!c) return;
    modal(`<h3>Call</h3><form data-form="edit-call" data-id="${esc(id)}">
      <div class="field"><label>Who</label><input class="input" name="who" value="${esc(c.who)}" required></div>
      <div class="field"><label>When</label><input class="input" type="datetime-local" name="when" value="${esc(c.when && /T/.test(c.when) ? c.when : c.when ? c.when + 'T12:00' : '')}"></div>
      <div class="field"><label>Notes</label><input class="input" name="notes" value="${esc(c.notes || '')}"></div>
      <div class="modal-actions"><button type="button" class="btn danger" data-action="delete" data-coll="calls" data-id="${esc(id)}">Delete</button><span class="spacer"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Save</button></div></form>`);
  }
  function openReminder(id) {
    const r = (D().reminders || []).find((x) => x.id === id);
    if (!r) return;
    modal(`<h3>Reminder</h3><form data-form="edit-reminder" data-id="${esc(id)}">
      <div class="field"><label>Reminder</label><input class="input" name="text" value="${esc(r.text)}" required></div>
      <div class="field"><label>Notes</label><input class="input" name="notes" value="${esc(r.notes || '')}"></div>
      <div class="modal-actions"><button type="button" class="btn danger" data-action="delete" data-coll="reminders" data-id="${esc(id)}">Delete</button><span class="spacer"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Save</button></div></form>`);
  }
  function openPhoto() {
    const ph = settings().dailyPhoto;
    modal(`<h3>Today's photo</h3><form data-form="photo">
      <div class="field"><label>Photo</label><input class="input" type="file" name="file" accept="image/*" required></div>
      <div class="field"><label>Caption (optional)</label><input class="input" name="caption" placeholder="Sunny on Gran Vía…" value=""></div>
      <p class="hint">Shows at the top of Today on every device until you change it.${ph?.date ? ` Current photo from ${esc(fmtDay(parse(ph.date)))}.` : ''}</p>
      <div class="modal-actions">${ph?.path ? '<button type="button" class="btn danger" data-action="photo-remove">Remove</button>' : ''}<span class="spacer"></span>
      <button type="button" class="btn ghost" data-action="close-modal">Cancel</button><button class="btn red">Upload</button></div></form>`);
  }
  function openMore() {
    modal(`<h3>More</h3><ul class="list">${TABS.filter((t) => !MOBILE_TABS.includes(t.id)).map((t) => `<li class="row clickable" data-action="tab" data-tab="${t.id}"><span class="nav-dot" style="${state.tab === t.id ? 'background:var(--red)' : ''}"></span><div class="row-main"><div class="row-title">${t.label}</div></div><div class="row-right">›</div></li>`).join('')}
      <li class="row clickable" data-action="settings"><span class="nav-dot"></span><div class="row-main"><div class="row-title">Settings</div></div><div class="row-right">›</div></li></ul>
      <div style="margin-top:10px">${syncLine()}</div>`);
  }
  function openSettings() {
    const c = state.cfg;
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    modal(`<h3>Settings</h3>
      <ul class="list">
        <li class="row"><div class="row-main"><div class="row-title">Data</div><div class="row-meta">${esc(c.owner)}/${esc(c.repo)} · ${esc(c.path)}</div></div></li>
        <li class="row"><div class="row-main"><div class="row-title">Sync</div><div class="row-meta">${syncLine()}</div></div><button class="btn ghost" data-action="sync-now">Sync now</button></li>
        <li class="row"><div class="row-main"><div class="row-title">Reminders on this device</div><div class="row-meta">${perm === 'granted' ? 'On while the app is open' : perm === 'denied' ? 'Blocked in system settings' : perm === 'unsupported' ? 'Not supported here. iPhone alerts come through Google Calendar.' : 'Off'}</div></div>
          ${perm === 'default' ? '<button class="btn ghost" data-action="notif-on">Turn on</button>' : ''}</li>
        <li class="row"><div class="row-main"><div class="row-title">Version</div><div class="row-meta">App ${VERSION}${window.desktop?.version ? ` · Mac shell ${esc(window.desktop.version)}` : ''}</div></div></li>
      </ul>
      <div class="modal-actions"><button class="btn danger" data-action="sign-out">Disconnect this device</button><span class="spacer"></span><button class="btn ghost" data-action="close-modal">Close</button></div>`);
  }

  /* ================= Reminders ================= */
  function scheduleReminders() {
    state.timers.forEach(clearTimeout);
    state.timers = [];
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const notified = load(K.notified, {});
    const def = settings().defaultReminderMinutes ?? 30;
    for (const o of occurrences(now, addDays(now, 2))) {
      if (o.allDay) continue;
      const mins = o.remind ?? def;
      if (!mins && mins !== 0) continue;
      if (o.remind === 0) continue;
      const at = +o.start - mins * 60000;
      const wait = at - Date.now();
      if (wait < -60000 || wait > 2 ** 31 - 1 || notified[o.key]) continue;
      state.timers.push(setTimeout(() => {
        const n = load(K.notified, {});
        if (n[o.key]) return;
        n[o.key] = Date.now();
        for (const k of Object.keys(n)) if (Date.now() - n[k] > 7 * 864e5) delete n[k];
        save(K.notified, n);
        try { new Notification(o.title, { body: `${fmtTime(o.start)}${o.location ? ' · ' + o.location : ''}`, tag: o.key }); } catch { /* ignore */ }
      }, Math.max(0, wait)));
    }
  }

  /* ================= Events ================= */
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
  function setTab(t) { state.tab = t; save(K.tab, t); closeModal(); render(); window.scrollTo(0, 0); }

  const actions = {
    tab: (el) => setTab(el.dataset.tab),
    more: openMore,
    settings: () => { closeModal(); openSettings(); },
    add: (el) => openAdd({ date: el.dataset.date, cat: el.dataset.cat }),
    'add-trip': () => openTrip(null),
    'close-modal': closeModal,
    'close-modal-bg': (el, ev) => { if (ev.target === el) closeModal(); },
    'open-occ': (el) => {
      const { type, id } = el.dataset;
      if (type === 'event') openEvent(id); else if (type === 'class') openClass(id); else if (type === 'trip') openTrip(id); else if (type === 'call') openCall(id);
    },
    'edit-trip': (el) => openTrip(el.dataset.id),
    'edit-todo': (el) => openTodo(el.dataset.id),
    'edit-call': (el) => openCall(el.dataset.id),
    'edit-reminder': (el) => openReminder(el.dataset.id),
    'toggle-reminder': (el) => { const r = D().reminders.find((x) => x.id === el.dataset.id); mutate({ op: 'update', coll: 'reminders', id: r.id, patch: { done: !r.done } }, `${r.done ? 'Reopen' : 'Done'} reminder: ${r.text}`); },
    'toggle-todo': (el) => { const t = D().todos.find((x) => x.id === el.dataset.id); mutate({ op: 'update', coll: 'todos', id: t.id, patch: { done: !t.done } }, `${t.done ? 'Reopen' : 'Complete'} to-do: ${t.text}`); },
    'toggle-call': (el) => { const c = D().calls.find((x) => x.id === el.dataset.id); mutate({ op: 'update', coll: 'calls', id: c.id, patch: { done: !c.done } }, `${c.done ? 'Reopen' : 'Done'} call: ${c.who}`); },
    delete: (el) => { if (!confirm('Delete this?')) return; mutate({ op: 'remove', coll: el.dataset.coll, id: el.dataset.id }, `Delete from ${el.dataset.coll}`); closeModal(); toast('Deleted'); },
    'cal-select': (el) => { state.calSelected = el.dataset.date; render(); },
    'cal-move': (el) => { const m = state.calMonth; state.calMonth = new Date(m.getFullYear(), m.getMonth() + Number(el.dataset.d), 1); render(); },
    'cal-today': () => { state.calMonth = null; state.calSelected = null; render(); },
    'sync-now': () => sync().then(() => { toast(state.sync === 'err' ? state.syncMsg : 'Synced'); if ($('.modal')) openSettings(); }),
    'notif-on': async () => { await Notification.requestPermission(); scheduleReminders(); openSettings(); },
    photo: openPhoto,
    'photo-remove': () => { mutate({ op: 'set', key: 'dailyPhoto', value: null }, 'Remove daily photo'); closeModal(); },
    'sign-out': () => { if (!confirm('Disconnect this device? Your data stays in GitHub.')) return; [K.cfg, K.data, K.sha, K.pending].forEach((k) => localStorage.removeItem(k)); state.cfg = null; state.data = null; state.pending = []; closeModal(); render(); },
  };
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action];
    if (fn) { if (el.tagName === 'A') ev.preventDefault(); fn(el, ev); }
  });

  const forms = {
    async photo(f) {
      const file = f.file.files[0]; if (!file) return;
      const btn = f.querySelector('button.red'); btn.disabled = true; btn.textContent = 'Uploading…';
      try { await uploadPhoto(file, f.caption.value.trim()); closeModal(); toast('Photo updated'); }
      catch { btn.disabled = false; btn.textContent = 'Upload'; toast('Upload failed. Try again.'); }
    },
    async setup(f) {
      const v = Object.fromEntries(new FormData(f));
      const cfg = { owner: (v.owner || DEFAULT_REPO.owner).trim(), repo: (v.repo || DEFAULT_REPO.repo).trim(), path: (v.path || DEFAULT_REPO.path).trim(), branch: (v.branch || DEFAULT_REPO.branch).trim(), token: v.token.trim() };
      const btn = f.querySelector('button.btn'); btn.disabled = true; btn.textContent = 'Connecting…';
      state.cfg = cfg;
      try {
        const { data, sha } = await pull();
        state.data = data; state.sha = sha; state.lastSync = new Date(); state.sync = 'ok';
        save(K.cfg, cfg); save(K.data, data); save(K.sha, sha);
        render(); loadWeather(); scheduleReminders();
        toast('Connected');
      } catch (e) {
        state.cfg = null;
        renderSetup(e.status === 401 ? 'GitHub rejected that token. Copy it again and paste the whole thing.' : e.status === 404 ? `Couldn't find ${cfg.owner}/${cfg.repo}/${cfg.path}. Make sure the token has access to that repo with Contents: Read and write.` : 'Could not reach GitHub. Check your connection.');
      }
    },
    'add-event'(f) { const ev = { id: uid('evt'), ...readEventForm(f) }; mutate({ op: 'add', coll: 'events', item: ev }, `Add event: ${ev.title}`); closeModal(); toast('Added'); },
    'edit-event'(f) { const patch = readEventForm(f); for (const k of ['end', 'location', 'notes', 'repeat', 'remind']) if (!(k in patch)) patch[k] = null; mutate({ op: 'update', coll: 'events', id: f.dataset.id, patch }, `Edit event: ${patch.title}`); closeModal(); toast('Saved'); },
    'add-todo'(f) { const v = Object.fromEntries(new FormData(f)); mutate({ op: 'add', coll: 'todos', item: { id: uid('todo'), text: v.text.trim(), due: v.due || null, category: v.category, done: false } }, `Add to-do: ${v.text}`); closeModal(); toast('Added'); },
    'todo-quick'(f) { const v = Object.fromEntries(new FormData(f)); if (!v.text.trim()) return; mutate({ op: 'add', coll: 'todos', item: { id: uid('todo'), text: v.text.trim(), due: v.due || null, category: 'general', done: false } }, `Add to-do: ${v.text}`); },
    'edit-todo'(f) { const v = Object.fromEntries(new FormData(f)); mutate({ op: 'update', coll: 'todos', id: f.dataset.id, patch: { text: v.text.trim(), due: v.due || null, category: v.category } }, `Edit to-do: ${v.text}`); closeModal(); },
    'add-call'(f) { const v = Object.fromEntries(new FormData(f)); mutate({ op: 'add', coll: 'calls', item: { id: uid('call'), who: v.who.trim(), when: v.when || null, notes: v.notes.trim() || null, done: false } }, `Add call: ${v.who}`); closeModal(); toast('Added'); },
    'reminder-quick'(f) { const v = Object.fromEntries(new FormData(f)); if (!v.text.trim()) return; mutate({ op: 'add', coll: 'reminders', item: { id: uid('rem'), text: v.text.trim(), notes: null, done: false } }, `Add reminder: ${v.text}`); },
    'add-reminder'(f) { const v = Object.fromEntries(new FormData(f)); mutate({ op: 'add', coll: 'reminders', item: { id: uid('rem'), text: v.text.trim(), notes: v.notes.trim() || null, done: false } }, `Add reminder: ${v.text}`); closeModal(); toast('Added'); },
    'edit-reminder'(f) { const v = Object.fromEntries(new FormData(f)); mutate({ op: 'update', coll: 'reminders', id: f.dataset.id, patch: { text: v.text.trim(), notes: v.notes.trim() || null } }, `Edit reminder: ${v.text}`); closeModal(); },
    'call-quick'(f) { const v = Object.fromEntries(new FormData(f)); if (!v.who.trim()) return; mutate({ op: 'add', coll: 'calls', item: { id: uid('call'), who: v.who.trim(), when: v.when || null, notes: null, done: false } }, `Add call: ${v.who}`); },
    'edit-call'(f) { const v = Object.fromEntries(new FormData(f)); mutate({ op: 'update', coll: 'calls', id: f.dataset.id, patch: { who: v.who.trim(), when: v.when || null, notes: v.notes.trim() || null } }, `Edit call: ${v.who}`); closeModal(); },
    trip(f) {
      const v = Object.fromEntries(new FormData(f));
      const t = { name: v.name.trim(), place: v.place.trim(), start: v.start || null, end: v.end || null, iata: v.iata.trim().toUpperCase() || null, lodging: v.lodging.trim() || null, tentative: !!v.tentative, notes: v.notes.trim() };
      if (f.dataset.id) mutate({ op: 'update', coll: 'trips', id: f.dataset.id, patch: t }, `Edit trip: ${t.name}`);
      else mutate({ op: 'add', coll: 'trips', item: { id: uid('trip'), ...t } }, `Add trip: ${t.name}`);
      closeModal(); toast('Saved');
    },
  };
  document.addEventListener('submit', (ev) => {
    const f = ev.target.closest('form[data-form]');
    if (!f) return;
    ev.preventDefault();
    forms[f.dataset.form]?.(f);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeModal();
    if (ev.target.closest('input, textarea, select') || ev.metaKey || ev.ctrlKey || !state.cfg?.token) return;
    if (ev.key === 'n') { ev.preventDefault(); openAdd(); }
    const i = Number(ev.key);
    if (i >= 1 && i <= TABS.length) setTab(TABS[i - 1].id);
  });
  $('#fab').addEventListener('click', () => openAdd({ date: state.tab === 'calendar' ? state.calSelected : undefined, cat: ['gym', 'nightlife'].includes(state.tab) ? state.tab : undefined, kind: state.tab === 'todos' ? 'todo' : state.tab === 'calls' ? 'call' : 'event' }));

  /* ================= Boot ================= */
  render();
  if (state.cfg?.token) { sync(); loadWeather(); scheduleReminders(); }
  setInterval(() => { updateNowBar(); }, 30000);
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 5 * 60000);
  setInterval(loadWeather, 30 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.cfg?.token) { sync(); updateNowBar(); } });
  window.addEventListener('online', () => sync());
  let lastDay = ymd(new Date());
  setInterval(() => { if (ymd(new Date()) !== lastDay) { lastDay = ymd(new Date()); render(); } }, 60000);

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
