'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const app = $('#app');
  const timerEl = $('#timer');
  const LETTERS = 'ABCD';
  const LS = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem('dip.' + k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('dip.' + k, JSON.stringify(v)); } catch { /* quota / private mode */ } },
    del(k) { localStorage.removeItem('dip.' + k); },
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const fmt = (n, d = 2) => Number(n).toFixed(d).replace(/\.?0+$/, '').replace('.', ',');
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

  let SECTIONS = [], Q = {}, BYSEC = {};
  let stats = LS.get('stats', {});          // id -> [încercări, corecte, ultimaCorectă]
  let mist = new Set(LS.get('mist', []));   // grile de refăcut
  let S = LS.get('session', null);          // sesiunea curentă
  let sel = new Set();                      // selecția curentă (indici originali)
  let tick = null;

  const save = () => { LS.set('stats', stats); LS.set('mist', [...mist]); LS.set('session', S); };

  // ---------- încărcare ----------
  fetch('data/q.json', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((db) => {
      SECTIONS = db.sections;
      SECTIONS.forEach((s) => (BYSEC[s.id] = []));
      db.questions.forEach((q) => { Q[q.id] = q; BYSEC[q.s].push(q.id); });
      // curăță referințe la grile care nu mai există
      mist = new Set([...mist].filter((id) => Q[id]));
      Object.keys(stats).forEach((id) => { if (!Q[id]) delete stats[id]; });
      if (S && (!Array.isArray(S.ids) || S.ids.some((id) => !Q[id]))) S = null;
      save();
      window.addEventListener('hashchange', route);
      route();
    })
    .catch(() => { app.innerHTML = '<div class="card">Nu s-au putut încărca grilele. Reîncarcă pagina.</div>'; });

  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  function route() {
    stopTimer();
    const h = location.hash.slice(1);
    if (h === 'sectiuni') return viewSections();
    if (h === 'simulare') return viewSimSetup();
    if (h === 'test' && S && !S.done) return viewQuestion();
    if (h === 'rezultat' && S) return viewResult();
    viewHome();
    window.scrollTo(0, 0);
  }

  // ---------- statistici ----------
  function secStats(sid) {
    const ids = BYSEC[sid];
    let seen = 0, ok = 0, m = 0;
    ids.forEach((id) => { const st = stats[id]; if (st) { seen++; if (st[2]) ok++; } if (mist.has(id)) m++; });
    return { n: ids.length, seen, ok, m };
  }
  function globalStats() {
    const ids = Object.keys(Q);
    let seen = 0, ok = 0;
    ids.forEach((id) => { const st = stats[id]; if (st) { seen++; if (st[2]) ok++; } });
    return { n: ids.length, seen, ok, m: mist.size };
  }

  // ---------- acasă ----------
  function viewHome() {
    const g = globalStats();
    const resume = S && !S.done
      ? `<div class="card"><div class="row"><div class="sp"><b>Sesiune în curs:</b> ${esc(S.title)}<div class="mut sm">${answeredCount()} / ${S.ids.length} grile răspunse</div></div>
         <button class="btn" data-a="resume">Continuă</button><button class="btn ghost" data-a="drop">Abandonează</button></div></div>`
      : (S && S.done ? `<div class="card row"><div class="sp">Ultimul rezultat: <b>${esc(S.title)}</b></div><button class="btn ghost" data-a="last">Vezi rezultatul</button></div>` : '');
    app.innerHTML = `
      <div class="card">
        <h1>Drept Internațional Public: grile</h1>
        <p class="mut sm" style="margin:0 0 12px">Cursurile 1–8 (până la succesiunea statelor) și spețele 1–13. ${g.n} grile semideschise, cu 1–3 variante corecte.</p>
        <div class="stats">
          <div class="stat"><b>${g.seen}/${g.n}</b><span class="mut sm">grile încercate</span></div>
          <div class="stat"><b>${pct(g.ok, g.seen)}%</b><span class="mut sm">corecte (ultima încercare)</span></div>
          <div class="stat"><b>${g.m}</b><span class="mut sm">greșeli de refăcut</span></div>
        </div>
      </div>
      ${resume}
      <div class="grid">
        <button class="mode" data-a="sections"><b>📚 Pe secțiuni</b><span class="mut sm">Exersezi câte un curs sau spețele, cu explicație după fiecare grilă.</span></button>
        <button class="mode" data-a="sim"><b>⏱️ Simulare test</b><span class="mut sm">20 de grile din toată materia, 60 de minute, notă finală. Poți alege și 40/60/100 sau toate.</span></button>
        <button class="mode" data-a="mist" ${g.m ? '' : 'disabled style="opacity:.55;cursor:default"'}><b>🔁 Refă greșelile (${g.m})</b><span class="mut sm">Doar grilele greșite. O grilă iese din listă când o rezolvi corect.</span></button>
        <button class="mode" data-a="all"><b>🗂️ Toate grilele</b><span class="mut sm">Toate cele ${g.n} grile, amestecate, cu feedback imediat. Progresul se salvează.</span></button>
      </div>
      <div class="row" style="margin-top:14px"><div class="sp"></div><button class="btn ghost sm" data-a="reset">Resetează progresul</button></div>`;
    app.onclick = (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      if (a === 'resume') go('#test');
      else if (a === 'last') go('#rezultat');
      else if (a === 'drop') { if (confirm('Abandonezi sesiunea curentă?')) { S = null; save(); viewHome(); } }
      else if (a === 'sections') go('#sectiuni');
      else if (a === 'sim') go('#simulare');
      else if (a === 'mist' && mist.size) start({ mode: 'mist', title: 'Refă greșelile', ids: shuffle([...mist]), fb: 'each' });
      else if (a === 'all') start({ mode: 'all', title: 'Toate grilele', ids: shuffle(Object.keys(Q)), fb: 'each' });
      else if (a === 'reset') {
        if (confirm('Ștergi tot progresul (statistici, greșeli, sesiune)?')) { stats = {}; mist = new Set(); S = null; save(); viewHome(); }
      }
    };
  }

  // ---------- secțiuni ----------
  function viewSections() {
    const rows = SECTIONS.map((s) => {
      const st = secStats(s.id);
      return `<div class="sec-item"><div class="t"><b>${esc(s.t)}</b><div class="mut sm">${esc(s.d)}</div>
        <div class="mut sm">${st.n} grile · încercate ${st.seen} · corecte ${pct(st.ok, st.seen)}%${st.m ? ` · <span style="color:var(--bad)">${st.m} greșite</span>` : ''}</div>
        <div class="prog"><i style="width:${pct(st.seen, st.n)}%"></i></div></div>
        <button class="btn" data-s="${s.id}">Start</button></div>`;
    }).join('');
    app.innerHTML = `<div class="card"><h2>Exersare pe secțiuni</h2>
      <div class="row sm">
        <label>Ordine <select id="ord"><option value="shuf">amestecate</option><option value="seq">ordinea din curs</option></select></label>
        <label>Grile <select id="flt"><option value="all">toate</option><option value="new">doar neîncercate</option><option value="bad">doar greșite</option></select></label>
      </div></div>
      <div class="card">${rows}</div>
      <button class="btn ghost" data-back>← Acasă</button>`;
    app.onclick = (e) => {
      if (e.target.closest('[data-back]')) return go('#');
      const sid = e.target.closest('[data-s]')?.dataset.s;
      if (!sid) return;
      let ids = BYSEC[sid].slice();
      const flt = $('#flt').value;
      if (flt === 'new') ids = ids.filter((id) => !stats[id]);
      if (flt === 'bad') ids = ids.filter((id) => mist.has(id));
      if (!ids.length) return alert('Nu există grile pentru filtrul ales în această secțiune.');
      if ($('#ord').value === 'shuf') ids = shuffle(ids);
      const s = SECTIONS.find((x) => x.id === sid);
      start({ mode: 'sec', title: s.t, ids, fb: 'each' });
    };
  }

  // ---------- simulare ----------
  function viewSimSetup() {
    const total = Object.keys(Q).length;
    const secs = SECTIONS.map((s) => `<label class="chk sm"><input type="checkbox" name="sec" value="${s.id}" checked> ${esc(s.t)} <span class="mut">(${BYSEC[s.id].length})</span></label>`).join('');
    app.innerHTML = `<div class="card"><h2>Simulare test</h2>
      <p class="mut sm" style="margin-top:0">Ca la test: 20 de grile semideschise, 1 oră. Grilele se aleg aleatoriu și proporțional din toate secțiunile bifate, deci fiecare simulare acoperă altă parte din materie.</p>
      <div class="row"><label>Număr de grile <select id="n">
        <option value="20" selected>20 (ca la test)</option><option value="40">40</option><option value="60">60</option><option value="100">100</option><option value="${total}">Toate (${total})</option>
      </select></label></div>
      <label class="chk"><input type="checkbox" id="fb" checked> Feedback și explicație după fiecare grilă</label>
      <label class="chk"><input type="checkbox" id="tm" checked> Cronometru (3 minute / grilă: 20 grile = 60 min)</label>
      <details style="margin-top:8px"><summary class="sm">Secțiuni incluse</summary><div style="margin-top:6px">${secs}</div></details>
      <div class="row" style="margin-top:14px"><button class="btn" id="go">Începe simularea</button><button class="btn ghost" data-back>← Acasă</button></div></div>`;
    app.onclick = (e) => {
      if (e.target.closest('[data-back]')) return go('#');
      if (!e.target.closest('#go')) return;
      const chosen = [...app.querySelectorAll('input[name=sec]:checked')].map((i) => i.value);
      if (!chosen.length) return alert('Bifează cel puțin o secțiune.');
      const n = +$('#n').value;
      const ids = pickStratified(chosen, n);
      start({ mode: 'sim', title: `Simulare: ${ids.length} grile`, ids, fb: $('#fb').checked ? 'each' : 'end', dur: $('#tm').checked ? ids.length * 180 : 0 });
    };
  }

  // alegere proporțională pe secțiuni (metoda celui mai mare rest)
  function pickStratified(secIds, n) {
    const pool = secIds.map((s) => ({ s, ids: shuffle(BYSEC[s]) }));
    const tot = pool.reduce((a, p) => a + p.ids.length, 0);
    if (n >= tot) return shuffle(pool.flatMap((p) => p.ids));
    pool.forEach((p) => { p.exact = (n * p.ids.length) / tot; p.k = Math.floor(p.exact); p.rem = p.exact - p.k + Math.random() * 1e-6; });
    let left = n - pool.reduce((a, p) => a + p.k, 0);
    pool.slice().sort((a, b) => b.rem - a.rem).forEach((p) => { if (left > 0 && p.k < p.ids.length) { p.k++; left--; } });
    // preferă grilele neîncercate sau greșite, apoi restul
    const out = [];
    pool.forEach((p) => {
      const pri = p.ids.filter((id) => !stats[id] || mist.has(id));
      const rest = p.ids.filter((id) => stats[id] && !mist.has(id));
      out.push(...pri.concat(rest).slice(0, p.k));
    });
    return shuffle(out);
  }

  // ---------- sesiune ----------
  function start(o) {
    const perm = {};
    o.ids.forEach((id) => (perm[id] = shuffle([0, 1, 2, 3])));
    S = { mode: o.mode, title: o.title, ids: o.ids, perm, i: 0, ans: {}, fb: o.fb, t0: Date.now(), dur: o.dur || 0, done: false };
    save();
    go('#test');
  }
  const answeredCount = () => (S ? S.ids.filter((id) => S.ans[id]).length : 0);
  const revealed = (id) => !!S.ans[id] && (S.fb === 'each' || S.done);

  function evalSel(id, s) {
    const c = Q[id].c;
    const ok = s.length === c.length && s.every((x) => c.includes(x));
    const part = !ok && s.length > 0 && s.every((x) => c.includes(x));
    return { s, ok, part };
  }
  function record(id, r) {
    const st = stats[id] || [0, 0, 0];
    stats[id] = [st[0] + 1, st[1] + (r.ok ? 1 : 0), r.ok ? 1 : 0];
    if (r.ok) mist.delete(id); else mist.add(id);
  }

  function viewQuestion() {
    const id = S.ids[S.i];
    const q = Q[id];
    const a = S.ans[id];
    const rev = revealed(id);
    sel = new Set(a ? a.s : []);
    const n = S.ids.length;
    const secT = SECTIONS.find((s) => s.id === q.s)?.t || '';
    const opts = S.perm[id].map((oi, k) => {
      let cls = '', tag = '';
      if (rev) {
        const isC = q.c.includes(oi), isS = sel.has(oi);
        if (isC && isS) { cls = 'ok'; tag = '<span class="tag ok">✓ corect</span>'; }
        else if (isC) { cls = 'ok miss'; tag = '<span class="tag ok">trebuia bifată</span>'; }
        else if (isS) { cls = 'bad'; tag = '<span class="tag bad">✗ greșită</span>'; }
      } else if (sel.has(oi)) cls = 'sel';
      return `<button class="opt ${cls}" data-o="${oi}" ${rev ? 'disabled' : ''}><span class="k">${LETTERS[k]}</span><span>${esc(q.o[oi])}</span>${tag}</button>`;
    }).join('');
    let verdict = '';
    if (rev) {
      const nc = q.c.length;
      verdict = a.ok ? `<div class="verdict ok">✓ Corect! (${nc} ${nc === 1 ? 'variantă corectă' : 'variante corecte'})</div>`
        : a.part ? `<div class="verdict part">◐ Parțial: ai bifat doar o parte din variantele corecte (${nc} în total). La test, grila nu se punctează.</div>`
        : `<div class="verdict bad">✗ Greșit. Corecte: ${S.perm[id].map((oi, k) => (q.c.includes(oi) ? LETTERS[k] : '')).join('')}</div>`;
      verdict += `<div class="expl">${esc(q.e)}</div>`;
    }
    const last = S.i === n - 1;
    let buttons;
    if (S.fb === 'each') {
      buttons = rev
        ? `<button class="btn" data-a="next">${last ? 'Vezi rezultatul' : 'Următoarea →'}</button>`
        : `<button class="btn" data-a="check" ${sel.size ? '' : 'disabled'}>Verifică</button>`;
      buttons = `<div class="row"><button class="btn ghost" data-a="prev" ${S.i ? '' : 'disabled'}>←</button>${!rev ? '<button class="btn ghost" data-a="skip">Sari peste</button>' : ''}</div>
        <div class="row"><button class="btn ghost sm" data-a="finish">Termină</button>${buttons}</div>`;
    } else {
      buttons = `<div class="row"><button class="btn ghost" data-a="prev" ${S.i ? '' : 'disabled'}>← Înapoi</button></div>
        <div class="row"><button class="btn ghost sm" data-a="finish">Finalizează testul</button>${last ? '' : '<button class="btn" data-a="next">Următoarea →</button>'}</div>`;
    }
    const dots = n <= 100 ? `<div class="dots">${S.ids.map((x, k) => {
      const ax = S.ans[x];
      let c = '';
      if (ax) c = revealed(x) ? (ax.ok ? 'ok' : 'bad') : 'a';
      return `<button class="${c} ${k === S.i ? 'cur' : ''}" data-j="${k}">${k + 1}</button>`;
    }).join('')}</div>` : '';
    app.innerHTML = `<div class="card">
      <div class="qhead"><span>Grila ${S.i + 1} / ${n} · ${answeredCount()} răspunse</span><span>${esc(secT)}</span></div>
      <p class="qtext">${esc(q.q)}</p>
      ${rev ? '' : '<p class="hint">Bifează toate variantele corecte (1, 2 sau 3).</p>'}
      <div id="opts">${opts}</div>
      ${verdict}
      <div class="nav">${buttons}</div>
      ${dots}
      <p class="kbd" style="margin:10px 0 0">Tastatură: 1–4 sau A–D bifează · Enter verifică / următoarea · ← → navigare</p>
    </div>`;
    startTimer();
    app.onclick = (e) => {
      const o = e.target.closest('[data-o]');
      if (o && !o.disabled) {
        const oi = +o.dataset.o;
        sel.has(oi) ? sel.delete(oi) : sel.add(oi);
        o.classList.toggle('sel', sel.has(oi));
        if (S.fb === 'end') storeSel(id);
        const chk = app.querySelector('[data-a=check]');
        if (chk) chk.disabled = !sel.size;
        return;
      }
      const j = e.target.closest('[data-j]');
      if (j) { S.i = +j.dataset.j; save(); return viewQuestion(); }
      const act = e.target.closest('[data-a]')?.dataset.a;
      if (act) action(act, id);
    };
  }

  function storeSel(id) {
    if (sel.size) S.ans[id] = evalSel(id, [...sel]); else delete S.ans[id];
    save();
  }

  function action(act, id) {
    const n = S.ids.length;
    if (act === 'check') {
      if (!sel.size) return;
      const r = evalSel(id, [...sel]);
      S.ans[id] = r; record(id, r); save();
      return viewQuestion();
    }
    if (act === 'next' || act === 'skip') {
      if (S.i < n - 1) { S.i++; save(); window.scrollTo(0, 0); return viewQuestion(); }
      if (S.fb === 'each') return finish();
      return;
    }
    if (act === 'prev') { if (S.i > 0) { S.i--; save(); window.scrollTo(0, 0); viewQuestion(); } return; }
    if (act === 'finish') {
      const un = n - answeredCount();
      const msg = un ? `Mai ai ${un} grile fără răspuns (se notează ca greșite). Finalizezi?` : 'Finalizezi?';
      if (S.fb === 'end' || un) { if (!confirm(msg)) return; }
      finish();
    }
  }

  function finish() {
    if (!S || S.done) return go('#rezultat');
    if (S.fb === 'end') S.ids.forEach((id) => { if (S.ans[id]) record(id, S.ans[id]); });
    S.done = true;
    S.t1 = Date.now();
    save();
    go('#rezultat');
  }

  // ---------- cronometru ----------
  function startTimer() {
    stopTimer();
    if (!S || !S.dur || S.done) { timerEl.hidden = true; return; }
    timerEl.hidden = false;
    const upd = () => {
      const left = Math.max(0, Math.round(S.dur - (Date.now() - S.t0) / 1000));
      timerEl.textContent = `⏱ ${String((left / 60) | 0).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
      timerEl.classList.toggle('low', left < 300);
      if (left <= 0) { stopTimer(); alert('Timpul a expirat.'); finish(); }
    };
    upd();
    tick = setInterval(upd, 1000);
  }
  function stopTimer() { if (tick) clearInterval(tick); tick = null; timerEl.hidden = true; }

  // ---------- rezultat ----------
  function viewResult() {
    if (!S.done) return go('#test');
    const n = S.ids.length;
    const ok = S.ids.filter((id) => S.ans[id]?.ok).length;
    const answered = answeredCount();
    const grade = (ok / n) * 10;
    const passCls = grade >= 6.5 ? 'pass' : 'fail';
    const passTxt = grade >= 7 ? 'Peste 7: punctul se ia.' : grade >= 6.5 ? 'Între 6,5 și 7: punctul se ia (la limită).' : 'Sub 6,5: punctul nu se ia.';
    const mins = Math.round(((S.t1 || Date.now()) - S.t0) / 60000);
    const bySec = {};
    S.ids.forEach((id) => { const s = Q[id].s; bySec[s] = bySec[s] || [0, 0]; bySec[s][1]++; if (S.ans[id]?.ok) bySec[s][0]++; });
    const tbl = SECTIONS.filter((s) => bySec[s.id]).map((s) => `<tr><td>${esc(s.t)}</td><td>${bySec[s.id][0]} / ${bySec[s.id][1]}</td><td>${pct(bySec[s.id][0], bySec[s.id][1])}%</td></tr>`).join('');
    const wrong = S.ids.filter((id) => !S.ans[id]?.ok);
    app.innerHTML = `<div class="card">
      <h2>${esc(S.title)}: rezultat</h2>
      <div class="row" style="gap:24px;align-items:flex-end">
        <div><div class="big ${passCls}">${fmt(grade)}</div><div class="mut sm">nota (din 10)</div></div>
        <div><b style="font-size:1.4rem">${ok} / ${n}</b><div class="mut sm">grile corecte · ${answered} răspunse · ${mins} min</div></div>
      </div>
      <p class="${passCls}" style="font-weight:600;margin:10px 0 0">${passTxt}</p>
      ${n === 20 ? '<p class="mut sm" style="margin:4px 0 0">La 20 de grile, fiecare grilă valorează 0,5 puncte.</p>' : ''}
    </div>
    <div class="card"><h2>Pe secțiuni</h2><table><tr><th>Secțiune</th><th>Corecte</th><th>%</th></tr>${tbl}</table></div>
    <div class="card"><div class="row"><h2 class="sp" style="margin:0">Recapitulare</h2>
      <label class="chk sm"><input type="checkbox" id="onlyBad" checked> doar greșite / fără răspuns (${wrong.length})</label></div>
      <div id="rev"></div></div>
    <div class="row">${wrong.length ? `<button class="btn" data-a="redo">🔁 Refă greșelile din acest test (${wrong.length})</button>` : ''}<button class="btn ghost" data-a="home">Acasă</button></div>`;
    const renderRev = () => {
      const only = $('#onlyBad').checked;
      const list = only ? wrong : S.ids;
      $('#rev').innerHTML = list.length ? list.map((id) => {
        const q = Q[id], a = S.ans[id];
        const s = new Set(a ? a.s : []);
        const os = S.perm[id].map((oi, k) => {
          const isC = q.c.includes(oi), isS = s.has(oi);
          const cls = isC ? 'ok' : isS ? 'bad' : '';
          const mark = isC && isS ? '✓' : isC ? '○ (nebifată)' : isS ? '✗' : '';
          return `<div class="o ${cls}"><b>${LETTERS[k]}.</b> ${esc(q.o[oi])} ${mark}</div>`;
        }).join('');
        const st = !a ? '<span class="mut">fără răspuns</span>' : a.ok ? '<span class="pass">corect</span>' : a.part ? '<span style="color:var(--warn)">parțial</span>' : '<span class="fail">greșit</span>';
        return `<div class="rev"><div class="sm mut">${S.ids.indexOf(id) + 1}. ${st}</div><b>${esc(q.q)}</b>${os}<div class="expl sm" style="margin-top:6px">${esc(q.e)}</div></div>`;
      }).join('') : '<p class="mut">Nicio greșeală. Felicitări!</p>';
    };
    renderRev();
    $('#onlyBad').onchange = renderRev;
    app.onclick = (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'redo') start({ mode: 'mist', title: 'Refă greșelile din test', ids: shuffle(wrong), fb: 'each' });
      if (a === 'home') go('#');
    };
  }

  // ---------- tastatură ----------
  document.addEventListener('keydown', (e) => {
    if (location.hash !== '#test' || !S || S.done || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.matches('input,select,textarea')) return;
    const id = S.ids[S.i];
    const k = e.key.toLowerCase();
    const idx = '1234'.indexOf(k) >= 0 ? '1234'.indexOf(k) : 'abcd'.indexOf(k);
    if (idx >= 0 && !revealed(id)) {
      app.querySelectorAll('#opts .opt')[idx]?.click();
      e.preventDefault();
    } else if (e.key === 'Enter') {
      const b = app.querySelector('[data-a=check]:not([disabled]),[data-a=next]');
      if (b) { b.click(); e.preventDefault(); }
    } else if (e.key === 'ArrowRight') {
      if (S.i < S.ids.length - 1 && (revealed(id) || S.fb === 'end')) action('next', id);
    } else if (e.key === 'ArrowLeft') action('prev', id);
  });
})();
