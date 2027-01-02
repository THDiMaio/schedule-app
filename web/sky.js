/* Live sky: an animated canvas that matches the current weather where you are.
   Location: device GPS (asks once); falls back to New York. Weather: Open-Meteo (no key).
   Test any state with ?sky=clear|clouds|rain|snow|fog|storm and &night=1 / &night=0. */
(() => {
  'use strict';
  const FALLBACK = { lat: 40.7128, lon: -74.006, name: 'New York' };
  const params = new URLSearchParams(location.search);
  const sky = { kind: 'clouds', isDay: true, wind: 8, cloud: 60, precip: 0, name: FALLBACK.name, label: '', ready: false };
  window.liveSky = sky;
  sky.debug = () => ({ photo: Object.keys(photos).join(','), stars: stars.length, clouds: clouds.length, W, H, dpr, kind: sky.kind, isDay: sky.isDay, cloud: sky.cloud });

  const kindFor = (code) => {
    if ([95, 96, 99].includes(code)) return 'storm';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 2) return 'clouds';
    return 'clear';
  };
  const LABEL = { clear: 'Clear', clouds: 'Cloudy', rain: 'Rain', snow: 'Snow', fog: 'Fog', storm: 'Thunderstorm' };

  function getPosition() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }), () => resolve(null), { timeout: 8000, maximumAge: 30 * 60000 });
    });
  }
  async function placeName(lat, lon) {
    try {
      const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
      const j = await r.json();
      return j.city || j.locality || j.principalSubdivision || '';
    } catch { return ''; }
  }
  async function refresh() {
    let pos = await getPosition();
    let name = FALLBACK.name;
    if (pos) name = (await placeName(pos.lat, pos.lon)) || 'Your location';
    else pos = FALLBACK;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pos.lat}&longitude=${pos.lon}&current=weather_code,is_day,wind_speed_10m,cloud_cover,precipitation,temperature_2m&daily=sunrise,sunset&timezone=auto&temperature_unit=fahrenheit&forecast_days=1`);
      const j = await r.json(); const c = j.current;
      sky.sunrise = j.daily?.sunrise?.[0]; sky.sunset = j.daily?.sunset?.[0]; sky.utcOffset = j.utc_offset_seconds;
      Object.assign(sky, { kind: kindFor(c.weather_code), isDay: !!c.is_day, wind: c.wind_speed_10m, cloud: c.cloud_cover, precip: c.precipitation, temp: Math.round(c.temperature_2m), name, ready: true });
    } catch { Object.assign(sky, { name, ready: true }); }
    applyOverrides();
    build();
  }
  function applyOverrides() {
    if (params.get('sky')) { sky.kind = params.get('sky'); sky.cloud = { clear: 5, clouds: 85, rain: 95, snow: 90, fog: 100, storm: 100 }[sky.kind] ?? 50; }
    if (params.has('night')) sky.isDay = params.get('night') !== '1';
    if (params.get('phase')) sky.isDay = params.get('phase') !== 'night';
    if (params.get('wind')) sky.wind = +params.get('wind');
    sky.label = `${sky.name} · ${LABEL[sky.kind] || ''}${sky.temp !== undefined && !params.get('sky') ? ` · ${sky.temp}°F` : ''}`;
    const el = document.getElementById('sky-label'); if (el) el.textContent = sky.label;
  }

  /* ---------- photos (sharp, per weather; see img/sky/credits.json) ---------- */
  let photoKeys = null; const photos = {};
  fetch('img/sky/credits.json').then((r) => r.json()).then((j) => { photoKeys = j; }).catch(() => { photoKeys = {}; });
  // time of day at the weather location: dawn (sunrise±1h), day, dusk (sunset−1.5h…+30m), night
  function phase() {
    if (params.get('phase')) return params.get('phase');
    const loc = (iso) => iso && Date.parse(iso + 'Z') - (sky.utcOffset || 0) * 1000; // local ISO → epoch
    const now = Date.now(), rise = loc(sky.sunrise), set = loc(sky.sunset);
    if (!rise || !set) return sky.isDay ? 'day' : 'night';
    if (now >= rise - 45 * 60000 && now < rise + 60 * 60000) return 'dawn';
    if (now >= set - 90 * 60000 && now < set + 30 * 60000) return 'dusk';
    return now > rise && now < set ? 'day' : 'night';
  }
  sky.phase = phase;
  const starNight = () => phase() === 'night' && ['clear', 'clouds'].includes(sky.kind);
  function photoFor() {
    if (!photoKeys || starNight()) return null;
    const ph = phase(), dn = ph === 'night' ? 'night' : 'day', k = sky.kind;
    const gold = ph === 'dawn' || ph === 'dusk' ? [ph, ph === 'dawn' ? 'dusk' : 'dawn'] : [];
    const order = { clear: [...gold, `clear-${dn}`, `clouds-${dn}`], clouds: [`clouds-${dn}`, ...gold, `clear-${dn}`], rain: ['rain', `clouds-${dn}`], storm: ['storm', 'rain', `clouds-${dn}`], snow: ['snow', `clouds-${dn}`], fog: ['fog', `clouds-${dn}`] }[k] || [`clear-${dn}`];
    const key = order.find((x) => photoKeys[x]);
    if (!key) return null;
    if (!photos[key]) { const im = new Image(); im.decoding = 'async'; im.src = `img/sky/${key}.jpg`; photos[key] = im; }
    const im = photos[key];
    im.key = key;
    return im.complete && im.naturalWidth ? im : null;
  }
  // colour-grade photos that don't match the hour (e.g. a daytime rain photo at night)
  function grade(ctx, im) {
    const ph = phase(), k = im.key;
    const isNightPic = /night/.test(k), isGold = k === 'dawn' || k === 'dusk';
    if (ph === 'night' && !isNightPic) { ctx.fillStyle = 'rgba(6,10,26,.55)'; ctx.fillRect(0, 0, W, H); }
    else if ((ph === 'dawn' || ph === 'dusk') && !isGold) { ctx.fillStyle = ph === 'dusk' ? 'rgba(255,120,40,.16)' : 'rgba(255,170,120,.14)'; ctx.fillRect(0, 0, W, H); }
    else if (ph === 'day' && isNightPic) { ctx.fillStyle = 'rgba(120,160,210,.12)'; ctx.fillRect(0, 0, W, H); }
  }
  function drawPhoto(ctx, im, tsec) {
    // cover-fit with a slow, gentle pan/zoom (Ken Burns) — drawn at full resolution, no blur
    const z = 1.08 + 0.04 * Math.sin(tsec / 40);
    const s = Math.max(W / im.naturalWidth, H / im.naturalHeight) * z;
    const dw = im.naturalWidth * s, dh = im.naturalHeight * s;
    const px = (dw - W) * (0.5 + 0.45 * Math.sin(tsec / 55)), py = (dh - H) * 0.5;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, -px, -py, dw, dh);
  }

  /* ---------- scene ---------- */
  let lastCanvas = null, W = 0, H = 0, dpr = 1, stars = [], milky = [], meteors = [], skyline = null, nextMeteor = 0, clouds = [], drops = [], flakes = [], fogs = [], flash = 0, t0 = performance.now();
  const rnd = (a, b) => a + Math.random() * (b - a);
  function build() {
    const n = (W * H) / 9000;
    const night = !sky.isDay;
    stars = night && sky.cloud < 90 && !['fog'].includes(sky.kind) ? Array.from({ length: Math.round(n * (sky.cloud < 40 ? 4 : 1.8)) }, () => ({ x: rnd(0, W), y: rnd(0, H * 0.85), r: rnd(0.4, 1.4), p: rnd(0, 6.28), s: rnd(0.6, 2.2) })) : [];
    const tints = ['255,255,255', '255,255,255', '255,255,255', '200,215,255', '255,232,200', '255,210,190'];
    if (starNight()) {
      const dense = sky.cloud < 50 ? 1 : 0.55;
      stars = Array.from({ length: Math.round(n * 7 * dense) }, () => ({ x: rnd(0, W), y: rnd(0, H), r: Math.random() < 0.06 ? rnd(1.3, 2) : rnd(0.35, 1.05), p: rnd(0, 6.28), s: rnd(0.5, 2.6), c: tints[(Math.random() * tints.length) | 0] }));
      // Milky Way: a diagonal band of tiny, dense stars (crisp points, no blur)
      milky = Array.from({ length: Math.round(n * 14 * dense) }, () => { const u = Math.random(), off = (Math.random() + Math.random() + Math.random() - 1.5) * H * 0.22; return { x: u * W * 1.2 - W * 0.1, y: H * 0.95 - u * H * 1.1 + off, r: rnd(0.25, 0.7), a: rnd(0.15, 0.6) }; });
      meteors = []; nextMeteor = performance.now() + rnd(1500, 3500);
      skyline = makeSkyline();
    } else { milky = []; meteors = []; skyline = null; }
    const cc = sky.kind === 'clear' ? 2 : Math.round(3 + (sky.cloud / 100) * 9);
    clouds = Array.from({ length: cc }, () => cloud(rnd(-0.2 * W, W)));
    drops = ['rain', 'storm'].includes(sky.kind) ? Array.from({ length: Math.round(n * (sky.kind === 'storm' ? 9 : 6)) }, () => drop(true)) : [];
    flakes = sky.kind === 'snow' ? Array.from({ length: Math.round(n * 4) }, () => flake(true)) : [];
    fogs = sky.kind === 'fog' ? Array.from({ length: 7 }, (_, i) => ({ y: H * (0.2 + i * 0.12), x: rnd(0, W), w: rnd(W * 0.6, W * 1.3), a: rnd(0.05, 0.12), s: rnd(4, 12) })) : [];
  }
  function cloud(x) {
    const w = rnd(200, 460);
    return { x, y: rnd(-20, H * 0.55), w, puffs: Array.from({ length: 6 }, () => ({ dx: rnd(-w / 2, w / 2), dy: rnd(-w * 0.08, w * 0.08), r: rnd(w * 0.18, w * 0.34) })), a: rnd(0.14, 0.3), s: rnd(0.6, 1.4) };
  }
  // NYC-style skyline silhouette with lit windows, pre-rendered once per size
  function makeSkyline() {
    const c = document.createElement('canvas'); c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    const base = H, maxH = Math.min(H * 0.42, 190);
    let x = -10;
    while (x < W + 10) {
      const w = rnd(18, 54), tall = Math.random() < 0.12, h = tall ? rnd(maxH * 0.75, maxH) : rnd(maxH * 0.2, maxH * 0.6);
      g.fillStyle = '#05070d'; g.fillRect(x, base - h, w, h);
      if (tall && Math.random() < 0.7) { // setbacks + spire
        g.fillRect(x + w * 0.2, base - h - h * 0.08, w * 0.6, h * 0.08);
        g.fillRect(x + w * 0.45, base - h - h * 0.22, Math.max(1.5, w * 0.08), h * 0.14);
        g.fillStyle = 'rgba(255,60,60,.9)'; g.fillRect(x + w * 0.45, base - h - h * 0.22 - 2, 2, 2);
      }
      for (let wy = base - h + 6; wy < base - 4; wy += 6) for (let wx = x + 3; wx < x + w - 3; wx += 5) {
        if (Math.random() < 0.22) { g.fillStyle = Math.random() < 0.8 ? 'rgba(255,214,150,.75)' : 'rgba(200,225,255,.7)'; g.fillRect(wx, wy, 2, 2.5); }
      }
      x += w + rnd(0, 4);
    }
    return c;
  }
  function meteor() {
    const ang = rnd(0.35, 0.75) * (Math.random() < 0.75 ? 1 : -1); // mostly falling right-to-left-ish
    return { x: rnd(W * 0.15, W * 0.95), y: rnd(0, H * 0.35), vx: -Math.cos(ang) * rnd(700, 1100) * Math.sign(ang), vy: Math.sin(Math.abs(ang)) * rnd(500, 800), life: 0, max: rnd(0.6, 1.1), len: rnd(90, 180) };
  }
  function nightScene(ctx, now, dt, tsec) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#02030a'); g.addColorStop(0.55, '#0a1024'); g.addColorStop(1, '#141a33');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (const m of milky) { ctx.globalAlpha = m.a; ctx.fillStyle = '#dfe6ff'; ctx.fillRect(m.x, m.y, m.r * 2, m.r * 2); }
    for (const st of stars) {
      st.x += dt * 1.5; if (st.x > W) st.x = 0;
      const tw = 0.5 + 0.5 * Math.sin(tsec * st.s + st.p);
      ctx.globalAlpha = 0.3 + 0.7 * tw; ctx.fillStyle = `rgb(${st.c})`;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 6.28); ctx.fill();
      if (st.r > 1.25 && tw > 0.85) { ctx.globalAlpha = 0.5 * tw; ctx.fillRect(st.x - st.r * 3, st.y - 0.4, st.r * 6, 0.8); ctx.fillRect(st.x - 0.4, st.y - st.r * 3, 0.8, st.r * 6); }
    }
    ctx.globalAlpha = 1;
    // crescent moon
    const narrow = W < 600, mx = narrow ? W - 42 : W * 0.8, my = narrow ? 64 : Math.max(44, H * 0.2), mr = narrow ? 14 : 17;
    const halo = ctx.createRadialGradient(mx, my, mr, mx, my, mr * 6); halo.addColorStop(0, 'rgba(200,212,255,.18)'); halo.addColorStop(1, 'rgba(200,212,255,0)');
    ctx.fillStyle = halo; ctx.fillRect(mx - mr * 6, my - mr * 6, mr * 12, mr * 12);
    ctx.save(); ctx.beginPath(); ctx.arc(mx, my, mr, 0, 6.28); ctx.clip();
    ctx.fillStyle = '#f1f0e8'; ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(mx + mr * 0.45, my - mr * 0.25, mr * 0.92, 0, 6.28); ctx.fill();
    ctx.restore();
    // shooting stars
    if (now > nextMeteor) { meteors.push(meteor()); if (Math.random() < 0.2) meteors.push(meteor()); nextMeteor = now + rnd(2500, 7000); }
    meteors = meteors.filter((m) => (m.life += dt) < m.max);
    for (const m of meteors) {
      m.x += m.vx * dt; m.y += m.vy * dt;
      const k = Math.sin((m.life / m.max) * Math.PI), sp = Math.hypot(m.vx, m.vy);
      const tx = m.x - (m.vx / sp) * m.len, ty = m.y - (m.vy / sp) * m.len;
      const lg = ctx.createLinearGradient(m.x, m.y, tx, ty); lg.addColorStop(0, `rgba(255,255,255,${0.95 * k})`); lg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = lg; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${k})`; ctx.beginPath(); ctx.arc(m.x, m.y, 1.5, 0, 6.28); ctx.fill();
    }
    if (skyline) ctx.drawImage(skyline, 0, 0, W, H);
  }
  function drop(any) { return { x: rnd(-W * 0.2, W * 1.1), y: any ? rnd(-H, H) : rnd(-H * 0.3, -10), l: rnd(10, 22), v: rnd(700, 1100) }; }
  function flake(any) { return { x: rnd(0, W), y: any ? rnd(-H, H) : rnd(-40, -5), r: rnd(1, 3.4), v: rnd(30, 80), p: rnd(0, 6.28) }; }

  function bg(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const day = sky.isDay;
    const k = sky.kind;
    const top = day ? (k === 'clear' ? '#1d3a5c' : k === 'storm' ? '#1a1d24' : k === 'snow' ? '#3a4452' : k === 'fog' ? '#3a3d42' : '#2a3442') : (k === 'clear' ? '#070b18' : k === 'storm' ? '#07080b' : '#0c0f16');
    const mid = day ? (k === 'clear' ? '#3f6787' : k === 'storm' ? '#262a31' : k === 'snow' ? '#5a6470' : k === 'fog' ? '#4d5056' : '#3b4552') : (k === 'clear' ? '#101a33' : '#12151d');
    g.addColorStop(0, top); g.addColorStop(0.7, mid); g.addColorStop(1, '#0b0b0c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (day && k === 'clear') { const s = ctx.createRadialGradient(W * 0.82, H * 0.12, 0, W * 0.82, H * 0.12, H * 0.9); s.addColorStop(0, 'rgba(255,214,150,.28)'); s.addColorStop(1, 'rgba(255,214,150,0)'); ctx.fillStyle = s; ctx.fillRect(0, 0, W, H); }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const canvas = document.getElementById('sky-canvas');
    if (!canvas || document.hidden) { t0 = now; return; }
    const rect = canvas.getBoundingClientRect();
    const d = Math.min(2, window.devicePixelRatio || 1);
    if (canvas !== lastCanvas || Math.round(rect.width) !== W || Math.round(rect.height) !== H || d !== dpr) {
      lastCanvas = canvas;
      W = Math.round(rect.width); H = Math.round(rect.height); dpr = d;
      canvas.width = W * dpr; canvas.height = H * dpr; build();
    }
    const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tsec0 = now / 1000;
    const im = photoFor();
    const night = starNight();
    if (night !== (milky.length > 0)) build();
    if (im) { drawPhoto(ctx, im, tsec0); grade(ctx, im); } else if (night) nightScene(ctx, now, dt, tsec0); else bg(ctx);
    const windPx = 4 + sky.wind * 1.6; // cloud drift px/s
    const tsec = now / 1000;
    if (!im && !night) for (const s of stars) {
      s.x += dt * 2; if (s.x > W) s.x = 0;
      ctx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(tsec * s.s + s.p));
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.28); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (!im && !night && !sky.isDay && ['clear', 'clouds'].includes(sky.kind) && sky.cloud < 80) {
      const mx = W * 0.78, my = Math.max(40, H * 0.22);
      const m = ctx.createRadialGradient(mx, my, 12, mx, my, 110); m.addColorStop(0, 'rgba(210,218,240,.22)'); m.addColorStop(1, 'rgba(210,218,240,0)');
      ctx.fillStyle = m; ctx.fillRect(mx - 110, my - 110, 220, 220);
      ctx.fillStyle = 'rgba(236,238,245,.92)'; ctx.beginPath(); ctx.arc(mx, my, 16, 0, 6.28); ctx.fill();
      ctx.fillStyle = 'rgba(12,16,30,.9)'; ctx.beginPath(); ctx.arc(mx + 7, my - 4, 14, 0, 6.28); ctx.fill();
    }
    const cloudTint = sky.isDay ? (sky.kind === 'storm' ? '40,44,52' : '215,222,232') : '120,130,150';
    if (!im && !night) for (const c of clouds) {
      c.x += dt * windPx * c.s;
      if (c.x - c.w > W) Object.assign(c, cloud(-c.w));
      for (const p of c.puffs) {
        const gx = c.x + p.dx, gy = c.y + p.dy;
        const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, p.r);
        g.addColorStop(0, `rgba(${cloudTint},${c.a})`); g.addColorStop(1, `rgba(${cloudTint},0)`);
        ctx.fillStyle = g; ctx.fillRect(gx - p.r, gy - p.r, p.r * 2, p.r * 2);
      }
    }
    if (drops.length) {
      const slant = Math.min(0.6, sky.wind / 60);
      ctx.strokeStyle = sky.isDay ? 'rgba(215,228,245,.55)' : 'rgba(185,200,225,.5)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const r of drops) {
        r.y += r.v * dt; r.x += r.v * slant * dt;
        if (r.y > H) Object.assign(r, drop(false));
        ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - r.l * slant, r.y - r.l);
      }
      ctx.stroke();
    }
    if (flakes.length) {
      ctx.fillStyle = 'rgba(248,250,252,.95)';
      for (const f of flakes) {
        f.y += f.v * dt; f.x += (Math.sin(tsec + f.p) * 18 + sky.wind * 0.6) * dt;
        if (f.y > H || f.x > W + 10) Object.assign(f, flake(false));
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.28); ctx.fill();
      }
    }
    if (!im) for (const f of fogs) {
      f.x += f.s * dt; if (f.x - f.w / 2 > W) f.x = -f.w / 2;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.w / 2);
      g.addColorStop(0, `rgba(200,204,210,${f.a})`); g.addColorStop(1, 'rgba(200,204,210,0)');
      ctx.fillStyle = g; ctx.fillRect(f.x - f.w / 2, f.y - f.w / 4, f.w, f.w / 2);
    }
    if (sky.kind === 'storm') {
      if (flash <= 0 && Math.random() < dt * 0.25) flash = 1;
      if (flash > 0) { ctx.fillStyle = `rgba(220,225,255,${0.35 * flash})`; ctx.fillRect(0, 0, W, H); flash -= dt * 3.5; }
    }
    // keep text legible
    const v = ctx.createLinearGradient(0, 0, 0, H); v.addColorStop(0, `rgba(11,11,12,${im ? 0.35 : 0})`); v.addColorStop(0.45, `rgba(11,11,12,${im ? 0.15 : 0.05})`); v.addColorStop(0.88, 'rgba(11,11,12,.25)'); v.addColorStop(1, 'rgba(11,11,12,1)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }

  applyOverrides();
  requestAnimationFrame(frame);
  refresh();
  setInterval(refresh, 15 * 60000);
  // re-apply label after the app re-renders the Today page
  new MutationObserver(() => { const el = document.getElementById('sky-label'); if (el && el.textContent !== sky.label) el.textContent = sky.label; }).observe(document.getElementById('main'), { childList: true });
})();
