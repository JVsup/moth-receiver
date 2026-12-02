/* A free needle measures the pigment under a finger, mouse, or keyboard cursor. */
(() => {
  'use strict';

  function waveFile(buffer) {
    const channels = buffer.numberOfChannels;
    const byteCount = buffer.length * channels * 2;
    const bytes = new ArrayBuffer(44 + byteCount);
    const view = new DataView(bytes);
    function word(offset, text) {
      for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
    }
    word(0, 'RIFF');
    view.setUint32(4, byteCount + 36, true);
    word(8, 'WAVE');
    word(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, buffer.sampleRate, true);
    view.setUint32(28, buffer.sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    word(36, 'data');
    view.setUint32(40, byteCount, true);
    const data = Array.from({length:channels}, (_, channel) => buffer.getChannelData(channel));
    let offset = 44;
    for (let i = 0; i < buffer.length; i += 1) {
      for (const channel of data) {
        const sample = Math.max(-1, Math.min(1, channel[i]));
        view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
        offset += 2;
      }
    }
    return new Blob([bytes], {type:'audio/wav'});
  }

  window.installMothPickup = function installMothPickup(sound, selected, hush) {
    const get = id => document.getElementById(id);
    const dialog = get('hand-dialog');
    if (typeof dialog.showModal !== 'function') return;
    const canvas = get('hand-surface');
    const maps = window.MothPickups;
    const book = new Map();
    const limit = 48;
    let station, pigment, cut, cursor, lastTap, pointer;
    let ready = null, version = 0, generation = 0, coilStudy = false;
    let replayTimer = 0, playing = false, rendering = false;

    function feedback(message, visible = false) {
      const status = get('hand-status');
      status.className = visible ? 'hand-feedback' : 'sr-only';
      status.textContent = message;
    }

    function lightAt(x, y) {
      const col = Math.min(maps.width - 1, Math.max(0, Math.floor(x * maps.width)));
      const row = Math.min(maps.height - 1, Math.max(0, Math.floor(y * maps.height)));
      const value = pigment.charCodeAt(row * maps.width + col);
      return value ? (value - 1) / 254 : null;
    }

    function cutCoil() {
      const marks = [];
      let previousStep = 0;
      for (let i = 0; i < 48; i += 1) {
        const [u,v] = window.mothCoil(i / 48 * Math.PI * 2, 0);
        const x = .5 + .50 * u, y = .43 + .20 * v;
        const value = lightAt(x,y);
        if (value === null) continue;
        marks.push({x,y,value,delay: marks.length ? (i - previousStep) * .155 : 0});
        previousStep = i;
      }
      return marks;
    }

    function describe() {
      if (cursor.value === null) return 'Bare glass · silence';
      return window.MothSound.pitchName(station, cursor.value) + ' · ' + Math.round(cursor.value * 100) + '% light';
    }

    function buttons() {
      get('cut-count').textContent = cut.length + (cut.length === 1 ? ' mark' : ' marks');
      get('replay-cut').disabled = cut.length === 0;
      get('replay-cut').textContent = playing ? 'Stop replay' : 'Replay cut';
      get('clear-cut').disabled = cut.length === 0;
      get('save-cut').disabled = cut.length === 0 || rendering;
      get('save-cut').textContent = rendering ? 'Cutting…' : 'Save WAV';
    }

    function draw() {
      if (!dialog.open) return;
      const {width:w, height:h} = canvas.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2.5);
      const width = Math.max(1, Math.round(w * dpr)), height = Math.max(1, Math.round(h * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.clearRect(0,0,w,h);
      ctx.beginPath();
      cut.forEach((mark,i) => {
        if (i === 0) ctx.moveTo(mark.x*w, mark.y*h);
        else ctx.lineTo(mark.x*w, mark.y*h);
      });
      ctx.strokeStyle = '#513726'; ctx.lineWidth = 2.8; ctx.stroke();
      ctx.strokeStyle = '#f6bf80'; ctx.lineWidth = 1.15; ctx.stroke();
      ctx.fillStyle = '#f9dcad';
      cut.forEach(mark => {
        ctx.beginPath();
        ctx.arc(mark.x*w,mark.y*h,1.8,0,Math.PI*2);
        ctx.fill();
      });
      const x = cursor.x*w, y = cursor.y*h;
      ctx.beginPath();
      ctx.arc(x,y,7.8,0,Math.PI*2);
      ctx.moveTo(x-13,y); ctx.lineTo(x-5,y); ctx.moveTo(x+5,y); ctx.lineTo(x+13,y);
      ctx.moveTo(x,y-13); ctx.lineTo(x,y-5); ctx.moveTo(x,y+5); ctx.lineTo(x,y+13);
      ctx.strokeStyle = '#382b21'; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = '#fff2c9'; ctx.lineWidth = 1.3; ctx.stroke();
      get('hand-reading').textContent = describe();
    }

    function point(x,y) {
      x = Math.max(.002, Math.min(.998, x));
      y = Math.max(.002, Math.min(.998, y));
      cursor = {x, y, value:lightAt(x,y)};
    }

    async function audible() {
      if (!ready) ready = sound.openPickup().catch(() => {
        ready = null;
        if (dialog.open) feedback('Audio output is unavailable. You can still draw and save your cut.', true);
        return false;
      });
      return ready;
    }

    function haltReplay() {
      generation += 1;
      playing = false;
      clearTimeout(replayTimer);
      buttons();
    }

    async function stamp(force) {
      if (cursor.value === null) return;
      const now = performance.now();
      if (!force && now - lastTap < 78) return;
      if (playing) haltReplay();
      const mark = {...cursor, delay:cut.length ? Math.min(.75, Math.max(.08, (now - lastTap) / 1000)) : 0};
      const previous = cut[cut.length - 1] || mark;
      if (!force && Math.abs(mark.x-previous.x) + Math.abs(mark.y-previous.y) < .006) return;
      lastTap = now;
      cut.push(mark);
      if (cut.length > limit) { cut.shift(); cut[0].delay = 0; }
      version += 1;
      const current = generation;
      buttons();
      draw();
      if (await audible() && dialog.open && generation === current) sound.touch(station, mark, previous);
    }

    function placePointer(event) {
      const rect = canvas.getBoundingClientRect();
      point((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    }

    canvas.addEventListener('pointerdown', event => {
      if (pointer !== null || event.button !== 0) return;
      event.preventDefault();
      canvas.focus({preventScroll:true});
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      placePointer(event);
      draw();
      stamp(true);
    });
    canvas.addEventListener('pointermove', event => {
      if (pointer !== null && event.pointerId !== pointer) return;
      if (playing && pointer === null) return;
      placePointer(event);
      if (event.pointerId === pointer) stamp(false);
      draw();
    });
    canvas.addEventListener('lostpointercapture', () => { pointer = null; });
    canvas.addEventListener('keydown', event => {
      const step = event.shiftKey ? 5 : 1;
      const deltas = {ArrowLeft:[-step/maps.width,0],ArrowRight:[step/maps.width,0],
        ArrowUp:[0,-step/maps.height],ArrowDown:[0,step/maps.height]};
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) { stamp(true); feedback(describe()); }
      } else if (deltas[event.key]) {
        event.preventDefault();
        if (playing) haltReplay();
        point(cursor.x + deltas[event.key][0], cursor.y + deltas[event.key][1]);
        draw();
        feedback(describe());
      }
    });

    get('clear-cut').addEventListener('click', () => {
      haltReplay();
      version += 1;
      cut.length = 0;
      lastTap = 0;
      draw();
      buttons();
      feedback('The cut has been cleared.');
    });
    async function replay() {
      if (playing) { haltReplay(); return; }
      const mine = ++generation;
      playing = true;
      buttons();
      const canPlay = await audible();
      if (mine !== generation || !dialog.open) return;
      let index = 0;
      function step() {
        if (mine !== generation || !dialog.open) return;
        const mark = cut[index];
        cursor = mark;
        if (canPlay) sound.touch(station, mark, cut[Math.max(0,index-1)]);
        draw();
        index += 1;
        if (index < cut.length) replayTimer = setTimeout(step, cut[index].delay * 1000);
        else { playing = false; buttons(); }
      }
      step();
    }
    get('replay-cut').addEventListener('click', replay);

    const offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    get('save-cut').hidden = !offline;
    get('save-cut').addEventListener('click', async () => {
      const revision = version;
      const specimen = station;
      const marks = cut.map(mark => ({...mark}));
      rendering = true;
      buttons();
      try {
        const result = await window.MothSound.renderCut(specimen, marks);
        if (!dialog.open || version !== revision) return;
        const url = URL.createObjectURL(waveFile(result));
        const link = document.createElement('a');
        link.href = url;
        link.download = specimen.slug + (coilStudy ? '-crossed-carriers.wav' : '-hand-cut.wav');
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        feedback('The wave file is ready.');
      } catch {
        if (dialog.open) feedback('This browser could not render the wave file. Your cut is still on the wing.', true);
      } finally {
        rendering = false;
        if (dialog.open) buttons();
      }
    });

    get('open-hand').hidden = false;
    get('coil-play').hidden = false;
    function openHand(specimen, useCoil) {
      hush();
      station = specimen;
      coilStudy = useCoil;
      pigment = atob(maps.plates[station.slug]);
      if (coilStudy) cut = cutCoil();
      else {
        if (!book.has(station.slug)) book.set(station.slug, []);
        cut = book.get(station.slug);
      }
      const last = cut[cut.length - 1];
      if (last) point(last.x,last.y);
      else point(...station.points[10]);
      lastTap = 0;
      pointer = null;
      ready = null;
      version += 1;
      get('hand-kind').textContent = coilStudy ? 'Crossed carriers · Notebook study' : 'Hand pickup';
      get('hand-title').textContent = station.name;
      get('hand-plate').src = 'assets/plates/' + station.slug + '.webp';
      get('hand-plate').alt = station.description;
      canvas.setAttribute('aria-label', station.name + ' playable wing');
      feedback('');
      buttons();
      dialog.showModal();
      draw();
      canvas.focus({preventScroll:true});
      if (coilStudy) replay();
    }
    get('open-hand').addEventListener('click', () => openHand(selected(),false));
    get('coil-play').addEventListener('click', () => {
      const velvet = window.MothSpecimens.find(specimen => specimen.slug === 'velvet');
      openHand(velvet,true);
    });
    function closeHand() {
      haltReplay();
      version += 1;
      pointer = null;
      ready = null;
      sound.stop();
      dialog.close();
    }
    get('close-hand').addEventListener('click', closeHand);
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      closeHand();
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeHand();
    });
    function park() {
      if (dialog.open) {
        haltReplay();
        ready = null;
        sound.stop();
      }
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) park(); });
    window.addEventListener('pagehide',park);
    if (typeof ResizeObserver === 'function') new ResizeObserver(draw).observe(canvas);
    else window.addEventListener('resize',draw);
  };
})();
