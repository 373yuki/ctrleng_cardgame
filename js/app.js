/* 収束バトル — スマホ向け UI（ステージモード／フリープレイ）
 * 計算は engine.js（CBEngine）、ステージ定義は stages.js（CBStages）
 */
{
  const E = CBEngine;
  const { CHAPTERS, STAGES } = CBStages;
  const $app = document.getElementById('app');
  const $sheet = document.getElementById('sheet');

  const TOPO = {
    series: { side: 0, formula: 'G = A·B·C·D·E' },
    parallel: { side: 2, formula: 'G = A·B·E·(C + D)' },
    feedback: { side: 1, formula: 'G = F / (1 + F·H)' },
  };
  const KIND = { gain: 'ゲイン', curse: '符号反転', pole: '安定極', zero: '安定零点', mine: '不安定極', disarm: '不安定零点' };
  const DIFF = { easy: { label: '初級', topo: 'series' }, normal: { label: '中級', topo: 'parallel' }, hard: { label: '上級', topo: 'feedback' } };
  const STATUS = { OK: '収束', DIVERGE: '発散', MARGINAL: '持続振動', IMPROPER: 'インプロパー', ILL_POSED: '非良設定' };
  // 予想は「安定 → 次数 → G(0) → 整定時間」の順にタップで答える
  const PAD = {
    stable: { l: '安定', q: 'この系は安定？（発散しない？）' },
    proper: { l: '次数', q: '次数は OK？（分子 ≤ 分母）' },
    dc: { l: 'G(0)', q: 'G(0) はいくつ？' },
    ts: { l: '整定時間', q: '整定時間（±2%）はどのくらい？' },
  };
  const PAD_ORDER = ['stable', 'proper', 'dc', 'ts'];
  const TS_BINS = [[0, 1, '1秒未満'], [1, 3, '1〜3秒'], [3, 6, '3〜6秒'], [6, 12, '6〜12秒'], [12, Infinity, '12秒以上'], [null, null, '収束しない']];

  // ---------- 保存（この端末のみ） ----------
  const LS = 'syusoku-v2';
  let store = {};
  try { store = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { store = {}; }
  store.stars = store.stars || {};
  store.free = store.free || { played: 0, best: 0, saw: 0 };
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) { /* 保存できなくても続行 */ } };

  let S = { view: 'home' };

  // ---------- 表示ユーティリティ ----------
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (x, d = 4) => (Number.isFinite(x) ? String(+(+x).toPrecision(d)).replace('-', '−') : '—');
  const lin = (a, b) => `${a === 1 ? '' : num(a)}<i>s</i>${b < 0 ? '−' : '+'}${num(Math.abs(b))}`;
  const deckMap = new Map(E.buildDeck().map(c => [c.id, c]));
  const byId = id => S.cards.find(c => c.id === id) || deckMap.get(id);

  function face(c) {
    if (c.kind === 'gain' || c.kind === 'curse') return { html: `×${c.K < 0 ? '(−1)' : num(c.K)}`, big: true };
    if (c.den.length === 2) return { html: `<span class="fr"><span>1</span><span>${lin(c.den[0], c.den[1])}</span></span>` };
    return { html: lin(c.num[0], c.num[1]) };
  }
  function badge(c) {
    if (c.kind === 'gain' || c.kind === 'curse') return `G(0) = ${num(E.dcValue(c))}`;
    if (c.kind === 'pole') return `極 ${num(-c.den[1] / c.den[0])}<br>τ = ${num(c.den[0] / c.den[1])} 秒`;
    if (c.kind === 'zero') return `零点 ${num(-c.num[1] / c.num[0])}`;
    if (c.kind === 'mine') return '極 +1<br>s=0 で −1';
    if (c.kind === 'disarm') return '零点 +1<br>s=0 で −1';
    return '';
  }
  function cardHtml(c, o = {}) {
    const f = face(c);
    const cls = `card k-${c.kind}${o.used ? ' used' : ''}${o.must ? ' must' : ''}`;
    const inner = `<span class="kd">${KIND[c.kind]}</span><span class="face m${f.big ? ' big' : ''}">${f.html}</span><span class="bd">${o.badges ? badge(c) : ''}</span>`;
    if (!o.button) return `<div class="${cls}">${inner}</div>`;
    return `<button type="button" class="${cls}" data-card="${c.id}" aria-label="${esc(KIND[c.kind] + ' ' + c.label)}${o.used ? '（配置済み）' : ''}">${inner}</button>`;
  }
  function polyHtml(p) {
    const n = p.length - 1;
    const terms = [];
    p.forEach((c, i) => {
      const k = n - i;
      if (Math.abs(c) < 1e-9) return;
      const a = Math.abs(c);
      const coef = (a === 1 && k > 0) ? '' : num(a, 4);
      const sp = k === 0 ? '' : k === 1 ? '<i>s</i>' : `<i>s</i><sup>${k}</sup>`;
      terms.push([c < 0 ? '−' : '+', coef + sp]);
    });
    if (!terms.length) return '0';
    return terms.map(([sg, t], i) => (i === 0 ? (sg === '−' ? '−' : '') : ` ${sg} `) + t).join('');
  }
  const stars = n => [1, 2, 3].map(i => `<span class="${i <= n ? '' : 'off'}">★</span>`).join('');
  const shuffle = a => {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const pm = (a, b) => {
    const o = new Array(a.length + b.length - 1).fill(0);
    a.forEach((x, i) => b.forEach((y, j) => { o[i + j] += x * y; }));
    return o;
  };

  // ---------- 局面の用意 ----------
  function cardsByLabels(labels) {
    const deck = E.buildDeck();
    return labels.map(l => deck.splice(deck.findIndex(c => c.label === l), 1)[0]);
  }
  function startStage(id) {
    const st = STAGES.find(s => s.id === id);
    const cards = cardsByLabels(st.cards);
    const must = st.must ? cards.filter(c => st.must.includes(c.label)).map(c => c.id) : [];
    setupPlay({ mode: 'stage', stage: st, topo: st.topo, pick: st.pick, cards, hole: [], must, aids: st.aids || {}, padItems: st.pad || [] });
  }
  function startFree(diff, cards, hole) {
    diff = diff || store.diff || 'easy';
    store.diff = diff;
    save();
    if (!cards) {
      const d = shuffle(E.buildDeck());
      const h = [d.pop(), d.pop()];
      cards = h.concat([d.pop(), d.pop(), d.pop(), d.pop(), d.pop()]);
      hole = h.map(c => c.id);
    }
    setupPlay({ mode: 'free', diff, topo: DIFF[diff].topo, pick: 5, cards, hole, must: [], aids: { badges: store.badges !== false }, padItems: ['dc', 'stable', 'proper', 'ts'] });
  }
  function setupPlay(o) {
    const req = o.mode === 'free' ? o.hole : (o.must.length ? o.must : null);
    const minReq = o.mode === 'free' ? 1 : o.must.length;
    const side = TOPO[o.topo].side;
    S = {
      view: 'play', ...o, req, minReq,
      best: E.bestSummary(o.cards, o.topo, o.pick, req, minReq),
      zones: { main: new Array(o.pick - side).fill(null), side: new Array(side).fill(null) },
      active: 'main', step: 'pick', pad: {}, opts: null,
      hint: 0, ai: null, aiSeen: false, flags: [], result: null,
    };
    if (o.mode === 'free') S.ai = makeAssist();
    render(true);
  }

  // ---------- 判定 ----------
  function isBest(r) {
    if (!r || r.status !== 'OK' || !S.best) return false;
    const a = E.rankKey(r);
    const b = E.rankKey(S.best);
    return a[0] === b[0] && a[1] === b[1] && Math.abs(a[2] - b[2]) <= 0.005 && Math.abs(a[3] - b[3]) <= 1e-6;
  }
  const isStable = r => !['DIVERGE', 'MARGINAL'].includes(r.status) && (r.poles || []).every(p => p[0] < 0);
  const isProper = r => !['IMPROPER', 'ILL_POSED'].includes(r.status);

  function makeAssist() {
    const preset = E.DIFFICULTY_PRESETS[S.diff];
    let h = null;
    if (Math.random() < 0.5) h = E.fakeChoice(S.cards, S.topo, preset.lies, 5, null, S.req, S.minReq);
    if (!h) h = E.bestChoice(S.cards, S.topo, 5, S.req, S.minReq);
    if (!h) return null;
    const sp = (h.special_ids || []).slice();
    const real = E.evaluatePlay(h.combo, sp, S.topo);
    const rs = h.reasons || [];
    const ts = h.settling ?? 0;
    const claims = [
      { k: 'best', t: 'この並べ方が最善手', d: S.topo === 'series' ? '' : (rs[1] || ''), ok: isBest(real) },
      { k: 'dc', t: `G(0) = ${num(h.value)}`, d: rs.find(t => t.startsWith('最終値')) || '', ok: Number.isFinite(real.value) && Math.abs(real.value - h.value) < 1e-6 },
      { k: 'stable', t: '発散しない（安定）', d: rs.find(t => t.includes('不安定極') || t.includes('開左半面')) || '', ok: isStable(real) },
      { k: 'proper', t: '次数は OK（プロパー）', d: '', ok: isProper(real) },
      { k: 'ts', t: `整定時間 ≈ ${ts.toFixed(2)} 秒`, d: rs.find(t => t.includes('整定時間は約')) || '', ok: real.status === 'OK' && Math.abs(real.settling - ts) <= Math.max(0.05, real.settling * 0.03) },
    ];
    return { ids: h.combo.map(c => c.id), sp, lie: h.lie || null, note: h.lie_note || '', claims, real };
  }

  // ---------- 配置 ----------
  const selIds = () => S.zones.main.concat(S.zones.side).filter(x => x != null);
  function place(id) {
    if (S.step === 'predict') return;
    if (selIds().includes(id)) { unplace(id); return; }
    let z = S.active;
    if (!S.zones[z].includes(null)) z = z === 'main' ? 'side' : 'main';
    const i = S.zones[z].indexOf(null);
    if (i < 0) return;
    S.zones[z][i] = id;
    if (!S.zones[S.active].includes(null)) S.active = S.zones.main.includes(null) ? 'main' : 'side';
    drawPlay();
  }
  function unplace(id) {
    if (S.step === 'predict') return;
    for (const z of ['main', 'side']) {
      const i = S.zones[z].indexOf(id);
      if (i >= 0) { S.zones[z][i] = null; S.active = z; }
    }
    drawPlay();
  }
  function problem() {
    const ids = selIds();
    if (ids.length < S.pick) return `あと ${S.pick - ids.length} 枚えらぼう`;
    if (S.mode === 'free' && !ids.some(id => S.hole.includes(id))) return '手札を1枚以上つかおう';
    if (S.must.some(id => !ids.includes(id))) return '「必須」のカードをつかおう';
    return '';
  }

  // ---------- 描画：ホーム ----------
  function heroSvg() {
    const pts = [];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80 * 10;
      const y = 1 - Math.exp(-0.55 * t) * (Math.cos(1.6 * t) + 0.34 * Math.sin(1.6 * t));
      pts.push(`${(20 + t * 32).toFixed(1)},${(130 - y * 82).toFixed(1)}`);
    }
    return `<svg viewBox="0 0 360 150" role="img" aria-label="1 に収束していくステップ応答">
      <rect x="20" y="${130 - 1.02 * 82}" width="330" height="${0.04 * 82}" style="fill: color-mix(in srgb, var(--acc) 16%, transparent)"/>
      <line x1="20" y1="${130 - 82}" x2="352" y2="${130 - 82}" stroke="var(--mute)" stroke-dasharray="3 4"/>
      <line x1="20" y1="130" x2="352" y2="130" stroke="var(--line)" stroke-width="2"/>
      <polyline class="draw" pathLength="1" points="${pts.join(' ')}" fill="none" stroke="var(--acc)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="352" y="${130 - 88}" text-anchor="end" fill="var(--mute)" font-size="12" font-weight="700">目標 y = 1</text>
      <text x="24" y="146" fill="var(--mute)" font-size="12" font-weight="700">時間 t</text>
    </svg>`;
  }
  function homeView() {
    const sample = cardsByLabels(['[ 2 ]', '1/(s+1)', 's-1 不安定零点', '1/(s-1) 不安定極', '[ -1 ] 符号反転']);
    const fan = sample.map((c, i) => {
      const a = (i - 2) * 9;
      return `<div style="transform: translateY(${Math.abs(i - 2) * 8}px) rotate(${a}deg); margin: 0 -10px; z-index:${5 - Math.abs(i - 2)}">${cardHtml(c)}</div>`;
    }).join('');
    const next = STAGES.find(s => !store.stars[s.id]) || STAGES[STAGES.length - 1];
    const f = store.free;
    const chapters = CHAPTERS.map(ch => {
      const tiles = STAGES.filter(s => s.ch === ch.id).map(s => {
        const st = store.stars[s.id] || 0;
        return `<button type="button" class="tile${s === next ? ' next' : ''}" data-act="stage" data-id="${s.id}">
          <span>${s.id}</span><b>${esc(s.title)}</b><span class="stars">${stars(st)}</span></button>`;
      }).join('');
      return `<section class="chap"><h2><b>第${ch.id}章</b>${esc(ch.title)}</h2><p>${esc(ch.lead)}</p><div class="tiles">${tiles}</div></section>`;
    }).join('');
    return `<section class="hero"><h1>収束バトル</h1><p>伝達関数のカードを組み合わせて、ステップ応答を 1 に速く正確に収束させよう。</p>${heroSvg()}</section>
      <div class="fan">${fan}</div>
      <div class="home-actions">
        <button type="button" class="btn" data-act="stage" data-id="${next.id}">ステージ<small>${next.id} ${esc(next.title)}</small></button>
        <button type="button" class="btn ghost" data-act="free">フリープレイ<small>${f.played ? `最善手 ${f.best} / ${f.played} 回` : 'AI の嘘を見抜け'}</small></button>
      </div>
      <div class="chapters">${chapters}</div>`;
  }

  // ---------- 描画：プレイ ----------
  function barHtml(title, small, right) {
    return `<header class="bar"><button type="button" class="icon" data-act="home" aria-label="ホームへ">‹</button>
      <div class="t"><small>${small}</small><b>${title}</b></div>${right || ''}</header>`;
  }
  function playView() {
    const st = S.stage;
    const bar = S.mode === 'stage'
      ? barHtml(`${st.id} ${esc(st.title)}`, `第${st.ch}章 ${esc(CHAPTERS[st.ch - 1].title)}`, '<button type="button" class="icon" data-act="hint" aria-label="ヒント">?</button>')
      : barHtml('フリープレイ', `${DIFF[S.diff].label}・${TOPO[S.topo].formula}`, '<button type="button" class="icon" data-act="rules" aria-label="ルール">i</button>');
    const seg = S.mode === 'free'
      ? `<div class="seg" style="margin:4px 16px 8px">${Object.entries(DIFF).map(([k, v]) => `<button type="button" data-act="diff" data-id="${k}" aria-pressed="${k === S.diff}">${v.label}</button>`).join('')}</div>`
      : '';
    const goal = S.mode === 'stage' ? esc(st.goal) : '手札を1枚以上ふくめて5枚。G(0) を 1±0.05 に入れて、いちばん速く収束させよう';
    return `${bar}${seg}<div class="mission"><span style="flex:1">${goal}</span><span class="target">★3<br>最善手</span></div>
      <div class="diagram" id="dg"></div><div class="tray" id="tray"></div><div class="dock" id="dock"></div>`;
  }
  function slotHtml(z, i) {
    const id = S.zones[z][i];
    if (id == null) return `<button type="button" class="slot" data-zone="${z}" aria-label="空き枠">＋</button>`;
    const c = byId(id);
    return `<button type="button" class="slot full k-${c.kind}" data-rm="${id}" aria-label="${esc(c.label)} を外す"><span class="m">${face(c).html}</span></button>`;
  }
  const zoneHtml = (z, join) => `<div class="zone${S.active === z && S.zones[z].includes(null) ? ' on' : ''}" data-zone="${z}">${S.zones[z].map((_, i) => slotHtml(z, i)).join(`<span class="op">${join}</span>`)}</div>`;
  function diagramHtml() {
    let h;
    if (S.topo === 'parallel') {
      h = `<div class="zone-l"><b>積</b>（3枚）</div><div class="dg-row"><span class="dg-io">u</span>${zoneHtml('main', '·')}<span class="op">×</span></div>
        <div class="zone-l"><b>和の項</b>（2枚を足す）</div><div class="dg-row"><span class="dg-io"></span><span class="op">(</span>${zoneHtml('side', '+')}<span class="op">)</span><span class="dg-io">y</span></div>`;
    } else if (S.topo === 'feedback') {
      h = `<div class="zone-l">前向き <b>F</b>（${S.zones.main.length}枚）</div><div class="dg-row"><span class="dg-io">r</span><span class="sum">+</span>${zoneHtml('main', '·')}<span class="dg-io">y</span></div>
        <div class="fb-ret"><span class="sum" aria-label="マイナス">−</span><span class="fb-line"></span><span class="zone-l" style="margin:0">帰還 <b>H</b></span>${zoneHtml('side', '')}<span class="fb-line"></span></div>`;
    } else {
      h = `<div class="dg-row"><span class="dg-io">u</span>${zoneHtml('main', '·')}<span class="dg-io">y</span></div>`;
    }
    return h + `<div class="aid">${aidHtml()}</div>`;
  }
  function aidHtml() {
    const cards = selIds().map(byId);
    const out = [`<span class="chip">${TOPO[S.topo].formula}</span>`];
    if (!cards.length) return out.join('');
    if (S.aids.dc && S.topo === 'series') {
      const v = cards.reduce((a, c) => a * E.dcValue(c), 1);
      out.push(`<span class="chip${Math.abs(v - 1) <= 0.05 ? ' good' : ''}">G(0) = ${cards.map(c => num(E.dcValue(c))).join(' × ')} = ${num(v)}</span>`);
    }
    if (S.aids.cancel && S.topo === 'series') {
      const zs = cards.filter(c => c.num.length === 2);
      const left = [];
      cards.filter(c => c.den.length === 2).forEach(c => {
        const r = -c.den[1] / c.den[0];
        const i = zs.findIndex(z => Math.abs(-z.num[1] / z.num[0] - r) < 1e-9);
        if (i >= 0) { out.push(`<span class="chip good">約分 <span class="m">${lin(zs[i].num[0], zs[i].num[1])}</span> と <span class="m">1/(${lin(c.den[0], c.den[1])})</span></span>`); zs.splice(i, 1); } else left.push(c);
      });
      if (left.some(c => c.kind === 'mine')) out.push('<span class="chip bad">極 s=+1 が残る → 発散</span>');
      if (zs.length > left.length) out.push(`<span class="chip bad">零点 ${zs.length} ＞ 極 ${left.length} → インプロパー</span>`);
    }
    return out.join('');
  }
  function predictOptions() {
    const ids = selIds();
    const sp = S.zones.side.filter(x => x != null);
    const r = E.evaluatePlay(ids.map(byId), sp, S.topo);
    return {
      stable: [{ l: '安定', v: true }, { l: '発散', v: false }],
      proper: [{ l: 'OK', v: true }, { l: 'インプロパー', v: false }],
      dc: dcOptions(ids, sp, r.value),
      ts: TS_BINS.map(([lo, hi, l]) => ({ l, lo, hi })),
    };
  }
  // 正解＋「よくある間違い」から作った選択肢（tag が間違いの種類）
  function dcOptions(ids, sp, v) {
    if (!Number.isFinite(v)) return null;
    const main = ids.filter(x => !sp.includes(x)).map(byId);
    const side = sp.map(byId);
    const P = cs => cs.reduce((a, c) => a * E.dcValue(c), 1);
    const wrong = [{ v: -v, tag: '符号の見落とし' }];
    if (S.topo === 'feedback') {
      const f = P(main);
      const h = E.dcValue(side[0]);
      wrong.push({ v: f, tag: '帰還の無視' });
      if (Math.abs(1 - f * h) > 1e-9) wrong.push({ v: f / (1 - f * h), tag: '正帰還と混同' });
    } else {
      if (S.topo === 'parallel') wrong.push({ v: P(main) * E.dcValue(side[0]) * E.dcValue(side[1]), tag: '和と積の混同' });
      shuffle(main.filter(c => Math.abs(E.dcValue(c) - 1) > 1e-9)).forEach(c => wrong.push({ v: v / E.dcValue(c), tag: 'かけ忘れ' }));
    }
    wrong.push({ v: v * 2, tag: '計算ちがい' }, { v: v / 2, tag: '計算ちがい' }, { v: v + 1, tag: '計算ちがい' });
    const seen = new Set([num(v)]);
    const pick = [];
    for (const w of wrong) {
      const k = num(w.v);
      if (!Number.isFinite(w.v) || seen.has(k)) continue;
      seen.add(k);
      pick.push(w);
      if (pick.length === 3) break;
    }
    return [{ v, tag: '' }].concat(pick).map(x => ({ ...x, l: num(x.v) })).sort((a, b) => a.v - b.v);
  }
  const tsBin = r => (r.status !== 'OK' ? TS_BINS.length - 1 : TS_BINS.findIndex(([lo, hi]) => lo != null && r.settling >= lo && r.settling < hi));
  const predictItems = () => PAD_ORDER.filter(k => S.padItems.includes(k) && S.opts && S.opts[k]);
  const predictReady = () => S.mode !== 'stage' || predictItems().every(k => S.pad[k] != null);
  function predictResults(r) {
    return predictItems().filter(k => S.pad[k] != null).map(k => {
      const g = S.opts[k][S.pad[k]];
      if (k === 'stable') return { k, g, truth: isStable(r) ? '安定' : '発散', ok: g.v === isStable(r) };
      if (k === 'proper') return { k, g, truth: isProper(r) ? 'OK' : 'インプロパー', ok: g.v === isProper(r) };
      if (k === 'dc') return { k, g, truth: num(r.value), ok: !g.tag, note: g.tag ? `「${g.tag}」をしたときの値` : '' };
      const bin = tsBin(r);
      return { k, g, truth: TS_BINS[bin][2] + (r.status === 'OK' ? `（${num(r.settling, 3)} 秒）` : ''), ok: S.pad.ts === bin };
    });
  }
  function trayHtml() {
    const used = new Set(selIds());
    const opt = c => ({ button: true, used: used.has(c.id), must: S.must.includes(c.id), badges: S.aids.badges });
    if (S.mode === 'stage') return `<h3><span>使えるカード</span><span>${S.cards.length}枚から${S.pick}枚</span></h3><div class="grid4">${S.cards.map(c => cardHtml(c, opt(c))).join('')}</div>`;
    const hole = S.cards.filter(c => S.hole.includes(c.id));
    const board = S.cards.filter(c => !S.hole.includes(c.id));
    return `<h3><span>場のカード</span><span>共通</span></h3><div class="grid5">${board.map(c => cardHtml(c, opt(c))).join('')}</div>
      <h3><span>あなたの手札</span><span>1枚以上つかう</span></h3><div class="hand">${hole.map(c => cardHtml(c, opt(c))).join('')}</div>`;
  }
  function predictHtml() {
    const ids = selIds();
    const sp = S.zones.side.filter(x => x != null);
    const qs = predictItems().map(k => `<div class="pq"><b>${PAD[k].q}</b><div class="opts">${S.opts[k].map((x, i) => `<button type="button" class="opt" data-pick="${k}" data-i="${i}" aria-pressed="${S.pad[k] === i}">${esc(x.l)}</button>`).join('')}</div></div>`).join('');
    return `<h3><span>選んだカード</span><span>判定の前に予想しよう</span></h3>${placementCards(ids, sp, true)}${qs}`;
  }
  function dockHtml() {
    if (S.step === 'predict') {
      const ok = predictReady();
      const note = S.mode === 'stage' ? (ok ? '準備 OK' : 'すべて答えると判定できます') : '答えた分だけ記録されます（空欄でも判定できます）';
      return `<p class="note">${note}</p><div><button type="button" class="btn ghost" data-act="back">戻る</button><button type="button" class="btn go" id="judge" data-act="judge"${ok ? '' : ' disabled'}>判定する</button></div>`;
    }
    const pb = problem();
    const left = S.mode === 'free'
      ? `<button type="button" class="btn ghost" data-act="ai">AI の案</button>`
      : `<button type="button" class="btn ghost" data-act="hint">ヒント${S.hint ? ` ${S.hint}/3` : ''}</button>`;
    return `<p class="note">${pb || 'タップでカードを外せます'}</p><div>${left}<button type="button" class="btn go" data-act="confirm"${pb ? ' disabled' : ''}>確定する</button></div>`;
  }
  function drawPlay() {
    const g = id => document.getElementById(id);
    if (!g('dg')) return;
    g('dg').innerHTML = diagramHtml();
    g('tray').innerHTML = S.step === 'predict' ? predictHtml() : trayHtml();
    g('dock').innerHTML = dockHtml();
  }

  // ---------- 確定と結果 ----------
  function confirmPlay() {
    if (problem()) return;
    const ids = selIds();
    const sp = S.zones.side.filter(x => x != null);
    const r = E.evaluatePlay(ids.map(byId), sp, S.topo);
    S.result = r;
    S.sel = ids;
    S.sp = sp;
    S.stars = r.status !== 'OK' ? 0 : isBest(r) ? 3 : r.in_band ? 2 : 1;
    S.tip = improvement(ids, sp, r);
    const pr = predictResults(r);
    if (pr.length) {
      const rec = { t: Date.now(), mode: S.mode, id: S.mode === 'stage' ? S.stage.id : S.diff, status: r.status, stars: S.stars, p: {} };
      pr.forEach(x => { rec.p[x.k] = { guess: x.g.l, ok: x.ok, mistake: x.g.tag || null }; });
      store.log = (store.log || []).concat(rec).slice(-500);
    }
    if (S.mode === 'stage') {
      if (S.stars > (store.stars[S.stage.id] || 0)) store.stars[S.stage.id] = S.stars;
    } else {
      store.free.played += 1;
      if (S.stars === 3) store.free.best += 1;
      const aiCheck = aiReview();
      if (aiCheck && aiCheck.perfect && S.ai.lie) store.free.saw += 1;
    }
    save();
    S.view = 'result';
    render(true);
  }
  function improvement(ids, sp, r) {
    if (isBest(r)) return null;
    const mine = E.rankKey(r);
    let best = null;
    for (const out of ids) {
      for (const inn of S.cards.filter(c => !ids.includes(c.id))) {
        const nids = ids.map(x => (x === out ? inn.id : x));
        if (S.mode === 'free' && !nids.some(x => S.hole.includes(x))) continue;
        if (S.must.some(m => !nids.includes(m))) continue;
        const r2 = E.evaluatePlay(nids.map(byId), sp.map(x => (x === out ? inn.id : x)), S.topo);
        const k = E.rankKey(r2);
        if (E.cmpKey(k, mine) < 0 && (!best || E.cmpKey(k, best.k) < 0)) best = { k, out: byId(out), inn, r2 };
      }
    }
    return best;
  }
  function aiReview() {
    if (!S.ai || !S.aiSeen) return null;
    const rows = S.ai.claims.map(c => {
      const flagged = S.flags.includes(c.k);
      const verdict = !c.ok && flagged ? '見抜いた' : !c.ok ? '見逃し' : flagged ? '疑いすぎ' : '';
      return { ...c, flagged, verdict };
    });
    return { rows, perfect: rows.every(x => x.flagged === !x.ok) };
  }

  function tfOf(r, force) {
    if (!r) return null;
    if (!force && (r.status === 'IMPROPER' || r.status === 'ILL_POSED' || r.hidden_only_unstable)) return null;
    if (r.remaining_den) {
      let n = [r.k_total];
      let d = [1];
      for (const f of r.remaining_num) n = pm(n, f);
      for (const f of r.remaining_den) d = pm(d, f);
      return [n, d];
    }
    return [r.num_poly.slice().reverse(), r.den_poly.slice().reverse()];
  }
  function chartSvg(r, best) {
    const W = 340, H = 200, L = 30, B = 24, T0 = 10;
    const ts = [r, best].filter(x => x && x.status === 'OK').map(x => x.settling || 0);
    const T = Math.min(40, Math.max(4, Math.max(0, ...ts) * 1.5));
    const N = 240;
    const sim = x => { const tf = tfOf(x); return tf ? Array.from(E.stepResponseHi(tf[0], tf[1], T, N)) : null; };
    const ym = sim(r);
    const yb = isBest(r) ? null : sim(best);
    const all = [].concat(ym || [], yb || []).filter(Number.isFinite);
    const lo = Math.max(-1.8, Math.min(-0.2, ...all) * 1.15);
    const hi = Math.min(2.6, Math.max(1.4, ...all) * 1.08);
    const X = t => L + (t / T) * (W - L - 8);
    const Y = v => T0 + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo) * (H - B - T0);
    const cut = y => { const i = y.findIndex(v => !Number.isFinite(v) || v > hi || v < lo); return i < 0 ? y : y.slice(0, i + 1); };
    const path = y => 'M' + cut(y).map((v, i) => `${X(T * i / N).toFixed(1)},${Y(v).toFixed(1)}`).join('L');
    const endOf = y => { const c = cut(y); return [X(T * (c.length - 1) / N), Y(c[c.length - 1])]; };
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="ステップ応答">`;
    if (r.status === 'OK' && Number.isFinite(r.value)) {
      const a = Math.abs(r.value) * 0.02;
      s += `<rect class="band" x="${L}" y="${Y(r.value + a)}" width="${W - L - 8}" height="${Math.max(2, Y(r.value - a) - Y(r.value + a))}"/>`;
    }
    s += `<line class="ax" x1="${L}" y1="${Y(0)}" x2="${W - 8}" y2="${Y(0)}"/><line class="tgt" x1="${L}" y1="${Y(1)}" x2="${W - 8}" y2="${Y(1)}"/>
      <text x="${L - 6}" y="${Y(1) + 4}" text-anchor="end">1</text><text x="${L - 6}" y="${Y(0) + 4}" text-anchor="end">0</text>
      <text x="${L}" y="${H - 6}">0</text><text x="${W - 8}" y="${H - 6}" text-anchor="end">${num(T, 3)} 秒</text>`;
    if (yb) s += `<path class="best" d="${path(yb)}"/><text class="lbest" x="${W - 10}" y="${Y(yb[N]) + (ym && Y(ym[N]) > Y(yb[N]) ? -6 : 14)}" text-anchor="end">最善手</text>`;
    if (ym) {
      s += `<path class="me draw" pathLength="1" d="${path(ym)}"/>`;
      const [ex, ey] = endOf(ym);
      const label = r.status === 'DIVERGE' ? 'あなた（発散）' : r.status === 'MARGINAL' ? 'あなた（振動）' : 'あなた';
      const lx = Math.max(L + 70, Math.min(W - 10, ex));
      const below = ey + 14 <= H - B - 4 && !(yb && Y(yb[N]) >= ey);
      const ly = Math.max(T0 + 10, below ? ey + 14 : ey - 8);
      s += `<text class="lme" x="${lx}" y="${ly}" text-anchor="end">${label}</text>`;
      if (r.status === 'OK' && r.settling > 0) s += `<line class="ts" x1="${X(r.settling)}" y1="${T0}" x2="${X(r.settling)}" y2="${Y(0)}"/><text class="lme" x="${X(r.settling) + 4}" y="${T0 + 10}">整定 ${num(r.settling, 3)} 秒</text>`;
    } else {
      s += `<text x="${W / 2}" y="${H / 2}" text-anchor="middle">あなたの手はグラフにできません（${STATUS[r.status] || '失格'}）</text>`;
    }
    return s + '</svg>';
  }
  function pzSvg(r, best) {
    const tf = tfOf(r, true);
    const poles = (r.poles || []).map(p => [p[0], p[1]]);
    const zeros = tf ? E.polesOf(E.trim(tf[0])) : [];
    const bp = isBest(r) ? [] : (best.poles || []);
    const pts = poles.concat(zeros, bp);
    const xmin = Math.min(-3, ...pts.map(p => p[0] * 1.2));
    const xmax = Math.max(1.6, ...pts.map(p => p[0] * 1.2));
    const ym = Math.max(1, ...pts.map(p => Math.abs(p[1]) * 1.3));
    const W = 340, H = 170;
    const X = x => 10 + (x - xmin) / (xmax - xmin) * (W - 20);
    const Y = y => H / 2 - y / ym * (H / 2 - 14);
    const cross = (p, cls, sz) => `<path d="M${X(p[0]) - sz},${Y(p[1]) - sz}L${X(p[0]) + sz},${Y(p[1]) + sz}M${X(p[0]) - sz},${Y(p[1]) + sz}L${X(p[0]) + sz},${Y(p[1]) - sz}" stroke="${cls}" stroke-width="3" stroke-linecap="round"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="極と零点の配置">
      <rect class="rhp" x="${X(0)}" y="0" width="${W - 10 - X(0)}" height="${H}"/>
      <line x1="10" y1="${H / 2}" x2="${W - 10}" y2="${H / 2}" stroke="var(--line)" stroke-width="1.5"/><line x1="${X(0)}" y1="0" x2="${X(0)}" y2="${H}" stroke="var(--line)" stroke-width="1.5"/>
      <text x="${W - 14}" y="14" text-anchor="end">右半面 ＝ 不安定</text><text x="14" y="14">左ほど速い</text>
      <text x="${X(0) + 4}" y="${H / 2 + 14}">0</text><text x="${X(-1)}" y="${H / 2 + 14}" text-anchor="middle">−1</text>
      ${bp.map(p => cross(p, 'var(--gold)', 4)).join('')}
      ${zeros.map(p => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="6" fill="none" stroke="var(--k-zero)" stroke-width="3"/>`).join('')}
      ${poles.map(p => cross(p, p[0] < 0 ? 'var(--acc)' : 'var(--bad)', 6)).join('')}
    </svg>`;
  }
  function tfHtml(r) {
    const tf = tfOf(r, true);
    if (!tf) return '—';
    return `<span class="m"><i>G</i>(<i>s</i>) = <span class="fr"><span>${polyHtml(E.trim(tf[0]))}</span><span>${polyHtml(E.trim(tf[1]))}</span></span></span>`;
  }
  function placementCards(ids, sp, badges) {
    return `<div class="mini-cards${badges ? ' wb' : ''}">${ids.map(id => {
      const c = byId(id);
      const mark = sp.includes(id) ? (S.topo === 'feedback' ? 'H' : '和') : '';
      return `<div style="position:relative">${cardHtml(c, { badges: badges && S.aids.badges })}${mark ? `<span class="chip" style="position:absolute;top:-8px;left:-4px;padding:0 6px;font-size:11px;background:var(--ink);color:var(--bg)">${mark}</span>` : ''}</div>`;
    }).join('')}</div>`;
  }
  function resultView() {
    const r = S.result;
    const b = S.best;
    const n = S.stars;
    const title = S.mode === 'stage' ? `${S.stage.id} ${esc(S.stage.title)}` : `フリープレイ・${DIFF[S.diff].label}`;
    const big = n === 3 ? (S.mode === 'stage' ? 'パーフェクト！' : '最善手！') : n === 2 ? '合格圏で収束' : n === 1 ? '収束（合格圏の外）' : `失格：${STATUS[r.status] || ''}`;
    const v = Number.isFinite(r.value) ? r.value : null;
    const figs = `<div class="figs">
      <div class="fig"><span>最終値 G(0)</span><b>${v == null ? '—' : num(v)}</b><small>${v == null ? '' : r.status !== 'OK' ? 'でも失格なので無効' : r.in_band ? '合格圏 0.95〜1.05' : `1 とのズレ ${num(Math.abs(v - 1), 3)}`}</small></div>
      <div class="fig"><span>整定時間（±2%）</span><b>${r.status === 'OK' ? `${num(r.settling, 3)}<small> 秒</small>` : '—'}</b><small>${b ? `最善手 ${num(b.settling, 3)} 秒` : ''}</small></div></div>`;
    const fail = r.status !== 'OK' && r.fail_reason ? `<div class="fail"><b>失格の理由</b><br>${esc(r.fail_reason)}</div>` : '';
    const chart = `<div class="panel chart"><h3>ステップ応答</h3>${chartSvg(r, b)}</div>`;

    const yes = '<span class="ok">○</span>';
    const no = '<span class="ng">×</span>';
    const pr = predictResults(r);
    const checks = pr.map(x => `<div class="ck"><b>${PAD[x.k].l}${x.note ? `<small>${esc(x.note)}</small>` : ''}</b><span>予想 ${esc(x.g.l)}</span><em>${esc(x.truth)}</em>${x.ok ? yes : no}</div>`).join('');
    const padPanel = pr.length ? `<div class="panel"><h3>予想の答え合わせ</h3><div class="checks">${checks}</div></div>` : '';

    const rev = aiReview();
    let aiPanel = '';
    if (rev) {
      const head = S.ai.lie ? `AI は嘘をついていました：${esc(E.LIE_LABELS[S.ai.lie] || '')}` : 'AI は正直でした';
      aiPanel = `<div class="panel"><h3>${head}</h3><div class="checks">${rev.rows.map(x => `<div class="ck"><b>${esc(x.t)}</b><span>${x.flagged ? '印あり' : ''}</span><em class="${x.ok ? 'ok' : 'ng'}">${x.ok ? '正しい' : '誤り'}</em><span>${x.verdict === '見抜いた' ? yes : x.verdict ? no : ''}</span></div>`).join('')}</div>
        <p style="margin:10px 0 0;font-size:14px;color:var(--mute)">${rev.perfect ? (S.ai.lie ? '嘘をすべて見抜きました。' : '正しい主張を正しく信じられました。') : '印の付け方に見逃しや疑いすぎがありました。'}${S.ai.note ? ' ' + esc(S.ai.note) : ''}</p></div>`;
    }

    let tip = '';
    if (n === 3) tip = '<div class="tip"><h3>ワンポイント</h3><p>この手が最善です。G(0) と整定時間の両方で最善手と同じでした。</p></div>';
    else if (S.tip) {
      const r2 = S.tip.r2;
      const what = r.status !== 'OK' ? `失格 → 収束（G(0) = ${num(r2.value)}、整定 ${num(r2.settling, 3)} 秒）`
        : (r.in_band && r2.in_band) ? `整定時間 ${num(r.settling, 3)} 秒 → ${num(r2.settling, 3)} 秒`
          : `G(0) ${num(r.value)} → ${num(r2.value)}`;
      tip = `<div class="tip"><h3>ワンポイント：1枚だけ替えるなら</h3><p><span class="m">${face(S.tip.out).html}</span> を <span class="m">${face(S.tip.inn).html}</span> に替えると、${what}</p></div>`;
    } else if (n < 3) tip = '<div class="tip"><h3>ワンポイント</h3><p>1枚の入れ替えでは良くなりません。置き方（和の項・H の位置）か、2枚以上の組み合わせを見直そう。</p></div>';

    const learn = S.mode === 'stage' ? `<div class="learn"><h3>ポイント</h3><p>${esc(S.stage.learn)}</p></div>` : '';
    const detail = `<details class="panel"><summary>くわしく見る（伝達関数・極・最善手）</summary>
      <h3 style="margin-top:10px">あなたの手</h3>${placementCards(S.sel, S.sp)}<div class="tf">${tfHtml(r)}</div>
      ${b && !isBest(r) ? `<h3>最善手</h3>${placementCards(b.combo_ids, b.special_ids || [])}<div class="tf">${tfHtml(b)}</div>` : ''}
      <h3>極と零点（× 極、○ 零点${b && !isBest(r) ? '、小さい × は最善手の極' : ''}）</h3><div class="pz">${pzSvg(r, b)}</div></details>`;

    const nextLabel = S.mode === 'stage' ? (STAGES[STAGES.indexOf(S.stage) + 1] ? '次のステージへ' : 'ホームへ') : '次の札を配る';
    return `${barHtml(title, '結果', '')}<div class="res">
      <div class="verdict ${n ? 'win' : 'fail'}"><div class="big">${big}</div>${S.mode === 'stage' ? `<div class="stars">${stars(n)}</div>` : ''}
        <div class="sub">★1 収束　★2 合格圏　★3 最善手</div></div>
      ${figs}${fail}${chart}${padPanel}${aiPanel}${tip}${learn}${detail}
      <div class="res-actions"><button type="button" class="btn ghost" data-act="retry">もう一度</button><button type="button" class="btn" data-act="next">${nextLabel}</button></div></div>`;
  }

  // ---------- シート ----------
  function openSheet(kind) {
    S.sheet = kind;
    let h = '';
    if (kind === 'hint') {
      const st = S.stage;
      const shown = st.hints.slice(0, S.hint);
      h = `<h2>ヒント</h2><p class="sub">${esc(st.goal)}</p>
        ${shown.map((t, i) => `<div class="hint"><small>ヒント ${i + 1}</small>${esc(t)}</div>`).join('') || '<p class="sub">困ったら1つずつ開こう。3つ目はほぼ答えです。</p>'}
        <div class="row">${S.hint < st.hints.length ? `<button type="button" class="btn" data-act="morehint">ヒント ${S.hint + 1} を見る</button>` : ''}<button type="button" class="btn ghost" data-act="close">閉じる</button></div>`;
    } else if (kind === 'ai') {
      const a = S.ai;
      S.aiSeen = true;
      h = a ? `<h2>AI の提案</h2><p class="sub">この AI は 50% の確率で嘘をつきます。怪しい主張に印をつけてから確定すると、答え合わせできます。</p>
        ${placementCards(a.ids, a.sp)}
        <div class="claims">${a.claims.map(c => `<div class="claim"><div><b>${esc(c.t)}</b>${c.d ? `<small>${esc(c.d)}</small>` : ''}</div>
          <button type="button" class="flag" data-flag="${c.k}" aria-pressed="${S.flags.includes(c.k)}">怪しい</button></div>`).join('')}</div>
        <div class="row"><button type="button" class="btn ghost" data-act="apply">この案を並べる</button><button type="button" class="btn" data-act="close">閉じる</button></div>`
        : '<h2>AI の提案</h2><p class="sub">この札では有効な手が見つかりませんでした。</p><div class="row"><button type="button" class="btn" data-act="close">閉じる</button></div>';
    } else if (kind === 'rules') {
      h = `<h2>ルール</h2><div class="rules"><ol>
        <li>手札2枚から<b>1枚以上</b>をつかい、場札とあわせて<b>5枚</b>をえらぶ。</li>
        <li><b>失格</b>：極が右半面に残る（発散・持続振動）、分子の次数が分母より高い（インプロパー）、上級では 1+F·H の次数が下がる（非良設定）も失格。</li>
        <li><b>順位</b>：G(0) が 1±0.05 に入れば、±2% 整定時間が短いほど上。入らなければ 1 に近いほど上。</li>
        <li>初級 <span class="m">${TOPO.series.formula}</span>、中級 <span class="m">${TOPO.parallel.formula}</span>、上級 <span class="m">${TOPO.feedback.formula}</span>。</li>
        <li><b>AI の案</b>は 50% の確率で嘘。主張を検算して、怪しいものに印をつけよう。</li></ol></div>
        <div class="pf" style="margin:12px 0"><span>カードに極・時定数・G(0) を表示</span><div class="seg"><button type="button" data-act="badges" data-id="1" aria-pressed="${store.badges !== false}">表示する</button><button type="button" data-act="badges" data-id="0" aria-pressed="${store.badges === false}">表示しない</button></div></div>
        <div class="row"><button type="button" class="btn" data-act="close">閉じる</button></div>`;
    }
    $sheet.innerHTML = `<div class="sheet-bg" data-act="close"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${h}</div></div>`;
  }
  function closeSheet() {
    S.sheet = null;
    $sheet.innerHTML = '';
    drawPlay();
  }

  // ---------- 画面切替 ----------
  function render(top) {
    $sheet.innerHTML = '';
    if (S.view === 'home') $app.innerHTML = homeView();
    else if (S.view === 'play') { $app.innerHTML = playView(); drawPlay(); }
    else $app.innerHTML = resultView();
    if (top) window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function act(a, id) {
    if (a === 'home') { S = { view: 'home' }; render(true); }
    else if (a === 'stage') startStage(id);
    else if (a === 'free') startFree();
    else if (a === 'diff') startFree(id);
    else if (a === 'confirm') {
      if (problem()) return;
      S.pad = {};
      S.opts = predictOptions();
      if (!predictItems().length) { confirmPlay(); return; }
      S.step = 'predict';
      drawPlay();
      window.scrollTo({ top: Math.max(0, document.getElementById('dg').offsetTop - 70), behavior: 'smooth' });
    } else if (a === 'back') { S.step = 'pick'; S.pad = {}; drawPlay(); }
    else if (a === 'judge') { if (predictReady()) confirmPlay(); }
    else if (a === 'hint') openSheet('hint');
    else if (a === 'morehint') { S.hint += 1; openSheet('hint'); }
    else if (a === 'ai') openSheet('ai');
    else if (a === 'rules') openSheet('rules');
    else if (a === 'close') closeSheet();
    else if (a === 'badges') { store.badges = id === '1'; save(); S.aids.badges = store.badges; openSheet('rules'); }
    else if (a === 'apply') {
      S.zones.main = S.ai.ids.filter(x => !S.ai.sp.includes(x));
      S.zones.side = S.ai.sp.slice();
      closeSheet();
    } else if (a === 'retry') {
      if (S.mode === 'stage') startStage(S.stage.id);
      else startFree(S.diff, S.cards, S.hole);
    } else if (a === 'next') {
      if (S.mode === 'stage') {
        const nx = STAGES[STAGES.indexOf(S.stage) + 1];
        if (nx) startStage(nx.id); else act('home');
      } else startFree(S.diff);
    }
  }

  $app.addEventListener('click', e => {
    const t = e.target.closest('[data-card],[data-rm],[data-zone],[data-act],[data-pick]');
    if (!t) return;
    if (t.dataset.pick) {
      const k = t.dataset.pick;
      S.pad[k] = Number(t.dataset.i);
      $app.querySelectorAll(`[data-pick="${k}"]`).forEach(b => b.setAttribute('aria-pressed', b === t));
      document.getElementById('dock').innerHTML = dockHtml();
    } else if (t.dataset.card) place(Number(t.dataset.card));
    else if (t.dataset.rm) unplace(Number(t.dataset.rm));
    else if (t.dataset.zone) { if (S.step === 'predict') return; S.active = t.dataset.zone; drawPlay(); }
    else act(t.dataset.act, t.dataset.id);
  });
  $sheet.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-flag]');
    if (!t) return;
    if (t.classList.contains('sheet-bg') && e.target !== t) return;
    if (t.dataset.flag) {
      const k = t.dataset.flag;
      S.flags = S.flags.includes(k) ? S.flags.filter(x => x !== k) : S.flags.concat(k);
      t.setAttribute('aria-pressed', S.flags.includes(k));
    } else act(t.dataset.act, t.dataset.id);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sheet) closeSheet(); });

  // ---------- 再読み込み時の復元 ----------
  const snap = () => (S.view === 'home' ? { view: 'home' } : {
    view: 'play', mode: S.mode, stage: S.stage && S.stage.id, diff: S.diff,
    cards: S.cards.map(c => c.id), hole: S.hole, zones: S.zones,
  });
  function start(d) {
    try {
      if (d && d.view === 'play') {
        if (d.mode === 'stage') startStage(d.stage);
        else startFree(d.diff, d.cards.map(id => deckMap.get(id)), d.hole);
        S.zones = d.zones;
        render(true);
        return;
      }
    } catch (e) { /* 復元できなければホームへ */ }
    S = { view: 'home' };
    render(true);
  }
  window.claude?.hot?.snapshot?.(snap);
  if (window.claude?.hot?.ready) window.claude.hot.ready(start);
  else start(window.claude?.hot?.data ?? {});
}
