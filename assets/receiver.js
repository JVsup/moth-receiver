(() => {
  'use strict';

  const stations = window.MothSpecimens;
  const sound = new window.MothSound();
  const byId = id => document.getElementById(id);
  const glass = document.querySelector('.glass');
  const object = document.querySelector('.specimen-object');
  const graticule = document.querySelector('.graticule');
  const needle = byId('needle');
  const trace = byId('trace');
  const dial = byId('dial');
  const listen = byId('listen');
  const dialog = byId('print-dialog');
  const entries = [...document.querySelectorAll('.specimen-entry')];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const wave = new Uint8Array(1024);
  let nearest = -1;
  let frequency = 88.4;
  let clarity = 1;
  let locked = true;
  let wantsSound = false;
  let lastFrame = 0;
  let animation = 0;
  let bounds;

  function surface(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    return {ctx, w: rect.width, h: rect.height};
  }

  function contain(w, h, ratio) {
    const width = Math.min(w, h * ratio);
    const height = width / ratio;
    return {x:(w - width) / 2, y:(h - height) / 2, width, height};
  }

  function ruledGlass() {
    const station = stations[nearest];
    if (!station) return;
    const {ctx, w, h} = surface(graticule);
    const img = object.getBoundingClientRect();
    const frame = glass.getBoundingClientRect();
    bounds = contain(img.width, img.height, station.width / station.height);
    const cx = w / 2;
    const cy = img.top - frame.top + bounds.y + bounds.height * (253 / station.height);
    const tenMM = bounds.width * (2 * station.wingWidth / station.width) * 10 / station.span;
    byId('scale-line').style.width = tenMM + 'px';
    const spacing = Math.max(10, tenMM / 4);

    function ruling(center, extent, vertical) {
      ctx.lineWidth = 1;
      const first = Math.ceil(-center / spacing);
      for (let i = first; center + i * spacing <= extent; i += 1) {
        const pos = Math.round(center + i * spacing) + .5;
        ctx.strokeStyle = i % 4 === 0 ? 'rgba(190,204,171,.13)' : 'rgba(190,204,171,.065)';
        ctx.beginPath();
        ctx.moveTo(vertical ? pos : 0, vertical ? 0 : pos);
        ctx.lineTo(vertical ? pos : w, vertical ? h : pos);
        ctx.stroke();
      }
    }
    ruling(cx, w, true);
    ruling(cy, h, false);
    const radius = tenMM * 2;
    ctx.strokeStyle = 'rgba(191,205,172,.21)';
    for (const fraction of [.5, 1, 1.5]) {
      ctx.setLineDash(fraction === 1 ? [] : [2, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius * fraction, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (let i = 0; i < 72; i += 1) {
      const a = i / 72 * Math.PI * 2;
      const inner = radius - (i % 6 === 0 ? 6 : 2);
      ctx.beginPath();
      ctx.moveTo(cx + inner * Math.cos(a), cy + inner * Math.sin(a));
      ctx.lineTo(cx + radius * Math.cos(a), cy + radius * Math.sin(a));
      ctx.stroke();
    }
  }

  function restingTrace(ctx, w, h) {
    const score = stations[nearest].score;
    const cut = score.concat([...score].reverse());
    const middle = h / 2;
    const x = i => 1 + i * (w - 2) / (cut.length - 1);
    const height = i => Math.max(1.2, (.91 - cut[i]) * h * .49);
    ctx.fillStyle = 'rgba(205,158,109,.13)';
    ctx.beginPath();
    cut.forEach((value, i) => {
      if (i === 0) ctx.moveTo(x(i), middle - height(i));
      else ctx.lineTo(x(i), middle - height(i));
    });
    for (let i = cut.length - 1; i >= 0; i -= 1) ctx.lineTo(x(i), middle + height(i));
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(221,177,128,.81)';
    ctx.beginPath();
    for (let i = 0; i < cut.length; i += 1) {
      const half = height(i);
      ctx.moveTo(x(i), middle - half);
      ctx.lineTo(x(i), middle + half);
      if (i < cut.length - 1) {
        const midX = (x(i) + x(i + 1)) / 2;
        const thin = (half + height(i + 1)) * .24;
        ctx.moveTo(midX, middle - thin);
        ctx.lineTo(midX, middle + thin);
      }
    }
    ctx.stroke();
  }

  function drawTrace() {
    const {ctx, w, h} = surface(trace);
    ctx.strokeStyle = '#747d69';
    ctx.lineWidth = .65;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    if (!sound.active || reduced.matches) {
      restingTrace(ctx, w, h);
      return;
    }
    sound.analyser.getByteTimeDomainData(wave);
    ctx.strokeStyle = '#e7aa7a';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    const step = Math.max(1, Math.floor(wave.length / Math.max(w, 200)));
    for (let i = 0; i < wave.length; i += step) {
      const y = h / 2 - Math.max(-1, Math.min(1, (wave[i] - 128) / 26)) * h * .45;
      if (i === 0) ctx.moveTo(0, y);
      else ctx.lineTo(i / (wave.length - 1) * w, y);
    }
    ctx.stroke();
  }

  function drawNeedle() {
    const {ctx} = surface(needle);
    const mark = sound.currentMark();
    if (!bounds || !mark || clarity < .12) return;
    const points = stations[nearest].points;
    const px = i => bounds.x + (mark.left ? 1 - points[i][0] : points[i][0]) * bounds.width;
    const py = i => bounds.y + points[i][1] * bounds.height;
    ctx.beginPath();
    points.forEach((point, i) => {
      if (i === 0) ctx.moveTo(px(i), py(i));
      else ctx.lineTo(px(i), py(i));
    });
    ctx.strokeStyle = 'rgba(255,235,185,.48)';
    ctx.setLineDash([2,4]);
    ctx.stroke();
    ctx.setLineDash([]);

    const x = px(mark.index), y = py(mark.index);
    const elapsed = sound.ctx.currentTime - mark.time;
    const pulse = reduced.matches ? 0 : Math.max(0, 1 - elapsed / .28);
    ctx.beginPath();
    ctx.arc(x, y, 4.7 + 4.6 * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,239,197,.9)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = mark.rest ? '#533b2c' : '#fff1be';
    ctx.fill();
  }

  function animate(time) {
    if (!sound.active) return;
    if (time - lastFrame >= (reduced.matches ? 120 : 32)) {
      drawTrace();
      drawNeedle();
      lastFrame = time;
    }
    animation = requestAnimationFrame(animate);
  }

  function repaint() {
    ruledGlass();
    drawTrace();
    drawNeedle();
  }

  function announce(message) {
    byId('announcement').textContent = message;
  }

  function rememberDial(atReceiver = false) {
    try {
      const url = new URL(location.href);
      url.searchParams.set('dial', frequency.toFixed(1));
      if (atReceiver === true) url.hash = 'receiver';
      history.replaceState(null, '', url);
    } catch { /* The whole receiver also works from file hosts with opaque origins. */ }
  }

  function setFrequency(value) {
    if (!Number.isFinite(value)) return;
    frequency = Math.round(Math.max(88, Math.min(108, value)) * 10) / 10;
    dial.value = frequency.toFixed(1);
    const distance = item => Math.abs(frequency - item.frequency);
    const station = stations.reduce((best, item) => distance(item) < distance(best) ? item : best);
    const index = stations.indexOf(station);
    const delta = distance(station);
    clarity = Math.exp(-1.25 * (delta / .77) ** 2);
    locked = delta < .251;
    const changed = index !== nearest;
    nearest = index;
    sound.tune(station, clarity);

    if (changed) {
      byId('station-name').textContent = station.name;
      byId('latin').textContent = station.latin;
      byId('plate').src = 'assets/plates/' + station.slug + '.webp';
      byId('plate').alt = station.description;
      byId('specimen-code').textContent = 'MR / ' + String(index + 1).padStart(2, '0');
      byId('record-freq').textContent = '/ ' + station.frequency.toFixed(1) + ' MHz';
      byId('field-note').textContent = station.note;
      byId('wingspan').textContent = station.span + ' mm';
      byId('voice').textContent = station.voice;
      byId('field-print').href = 'assets/prints/' + station.slug + '.png';
      byId('field-print').setAttribute('aria-label', 'Open the field print for ' + station.name);
    }
    entries.forEach((entry, i) => {
      if (i === nearest && locked) entry.setAttribute('aria-current', 'true');
      else entry.removeAttribute('aria-current');
    });
    byId('readout').firstChild.nodeValue = frequency.toFixed(1) + ' ';
    byId('lock').textContent = locked ? 'Signal locked' : clarity > .25 ? 'Signal fading' : 'Between stations';
    byId('specimen-label').textContent = locked ? 'Tuned specimen' : 'Nearest specimen';
    dial.setAttribute('aria-valuetext', frequency.toFixed(1) + ' megahertz, ' +
      (locked ? station.name : 'nearest is ' + station.name + ' at ' + station.frequency));
    byId('level').querySelectorAll('b').forEach((bar, i) => bar.classList.toggle('dim', clarity < (i + 1) * .22));
    byId('plate').style.opacity = String(.12 + clarity * .88);
    byId('plate').style.filter = 'drop-shadow(0 6px 6px #10160f55) grayscale(' +
      (1 - clarity) * .82 + ') blur(' + (1 - clarity) * 1.6 + 'px)';
    if (changed) repaint();
    else drawNeedle();
  }

  function tuneTo(station, atReceiver = false) {
    setFrequency(station.frequency);
    rememberDial(atReceiver);
    announce(station.name + ', ' + station.frequency + ' megahertz.');
  }

  function stepStation(direction) {
    const next = direction > 0
      ? stations.find(s => s.frequency > frequency + .049) || stations[0]
      : [...stations].reverse().find(s => s.frequency < frequency - .049) || stations[stations.length - 1];
    tuneTo(next);
  }

  function refreshListening() {
    listen.setAttribute('aria-pressed', String(sound.active));
    byId('listen-copy').textContent = sound.active ? 'Pause' : 'Listen in';
    trace.setAttribute('aria-label', sound.active && !reduced.matches
      ? 'Live waveform of the receiver output' : 'Ink density sampled along the forewing');
    trace.previousElementSibling.textContent = sound.active && !reduced.matches ? 'Live signal' : 'Wing trace';
    cancelAnimationFrame(animation);
    if (sound.active) animation = requestAnimationFrame(animate);
    else { drawNeedle(); drawTrace(); }
  }

  function hush() {
    wantsSound = false;
    sound.stop();
    refreshListening();
  }

  async function toggleSound() {
    byId('audio-error').hidden = true;
    if (wantsSound) {
      hush();
      announce('Receiver paused.');
      return;
    }
    wantsSound = true;
    try {
      if (await sound.start()) {
        refreshListening();
        announce('Listening at ' + frequency.toFixed(1) + ' megahertz.');
      }
    } catch {
      hush();
      const error = byId('audio-error');
      error.textContent = 'Audio could not start in this browser. You can still tune and open the field prints.';
      error.hidden = false;
    }
  }

  function drawCoils() {
    const canvas = byId('coil-drawing');
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0,0,w,h);
    ctx.strokeStyle = '#b7ac97';
    ctx.lineWidth = 1;
    ctx.setLineDash([3,5]);
    ctx.beginPath(); ctx.moveTo(w*.02,h*.5); ctx.lineTo(w*.98,h*.5);
    ctx.moveTo(w*.5,h*.04); ctx.lineTo(w*.5,h*.96); ctx.stroke();
    ctx.setLineDash([]);
    for (let coil = 0; coil < 30; coil += 1) {
      const shift = (coil / 29 - .5) * .69;
      ctx.beginPath();
      for (let i = 0; i <= 560; i += 1) {
        const t = i / 560 * Math.PI * 2;
        const [u,v] = window.mothCoil(t,shift);
        const x = w * (.5 + .52 * u);
        const y = h * (.52 + .31 * v);
        if (i === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      }
      ctx.strokeStyle = coil % 5 === 0 ? '#794028' : 'rgba(146,82,45,.57)';
      ctx.lineWidth = coil % 5 === 0 ? 1.6 : 1;
      ctx.stroke();
    }
  }

  dial.addEventListener('input', () => setFrequency(Number(dial.value)));
  dial.addEventListener('change', () => rememberDial());
  byId('previous').addEventListener('click', () => stepStation(-1));
  byId('next').addEventListener('click', () => stepStation(1));
  listen.addEventListener('click', toggleSound);
  entries.forEach((entry, i) => {
    entry.href = '?dial=' + stations[i].frequency + '#receiver';
    entry.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
      event.preventDefault();
      tuneTo(stations[i], true);
      byId('receiver').scrollIntoView({block:'start', behavior: reduced.matches ? 'instant' : 'smooth'});
      dial.focus({preventScroll:true});
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && wantsSound) hush();
  });
  window.addEventListener('pagehide', () => { if (wantsSound) hush(); });
  reduced.addEventListener('change', refreshListening);

  byId('field-print').addEventListener('click', event => {
    if (typeof dialog.showModal !== 'function' || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const station = stations[nearest];
    const path = 'assets/prints/' + station.slug + '.png';
    const printImage = byId('print-image');
    printImage.src = path;
    printImage.alt = 'Field print of ' + station.name + ' at ' + station.frequency +
      ' megahertz. ' + station.description + ' ' + station.note + ' The 24 marks below trace the right forewing.';
    byId('print-paper').disabled = !printImage.complete || !printImage.naturalWidth;
    byId('print-caption').textContent = station.name + ' · ' + station.frequency.toFixed(1) + ' MHz';
    byId('download').href = path;
    byId('download').download = station.slug + '-field-print.png';
    document.body.classList.add('proofing');
    dialog.showModal();
  });
  byId('print-image').addEventListener('load', () => { byId('print-paper').disabled = false; });
  byId('print-paper').addEventListener('click', () => window.print());
  dialog.addEventListener('close', () => {
    if (!dialog.open) document.body.classList.remove('proofing');
  });
  byId('close-print').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });

  const nav = [...document.querySelectorAll('.masthead nav a')];
  const sections = nav.map(a => document.querySelector(a.hash));
  function locate() {
    let current = 0;
    sections.forEach((section, i) => {
      if (section.getBoundingClientRect().top <= innerHeight * .42) current = i;
    });
    if (document.documentElement.scrollHeight - window.scrollY - innerHeight < 4) current = nav.length - 1;
    nav.forEach((a,i) => {
      if (i === current) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
  }
  window.addEventListener('scroll', locate, {passive:true});
  const param = new URLSearchParams(location.search).get('dial');
  setFrequency(param !== null && param.trim() && Number.isFinite(Number(param)) ? Number(param) : stations[0].frequency);
  window.installMothPickup(sound, () => stations[nearest], hush);
  drawCoils();
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(repaint);
    observer.observe(glass);
    observer.observe(trace);
  } else window.addEventListener('resize', repaint);
  window.addEventListener('pageshow', locate);
})();
