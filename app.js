(() => {
'use strict';

const KEY = 'familymap.v1';
const PREFS = 'familymap.prefs';
const W = 200, H = 56;
const SX = -W / 2 + 26; // station centre, relative to the person's box centre
const R = 24;           // station radius
const LINES = ['#d7262e', '#1666b0', '#2e9b4f', '#ef7d00', '#7b3fa0', '#00939b', '#c2387a', '#8a5a2b', '#4b5bd4', '#6d8f00'];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const thisYear = new Date().getFullYear();

/* ---------- storage ---------- */

function blank() { return { version: 1, familyName: 'Our family', people: {}, partnerships: [] }; }
function readStore(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function writeStore(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }

function clean(d) {
  // Accept a saved or imported family and drop links that point nowhere.
  const out = blank();
  if (!d || typeof d !== 'object' || typeof d.people !== 'object') return out;
  out.familyName = String(d.familyName || out.familyName);
  for (const p of Object.values(d.people)) {
    if (!p || !p.id) continue;
    out.people[p.id] = { ...p, parents: Array.isArray(p.parents) ? p.parents : [] };
  }
  for (const p of Object.values(out.people)) p.parents = [...new Set(p.parents)].filter((id) => out.people[id] && id !== p.id).slice(0, 2);
  out.partnerships = (Array.isArray(d.partnerships) ? d.partnerships : [])
    .filter((u) => u && out.people[u.a] && out.people[u.b] && u.a !== u.b)
    .map((u) => ({ id: u.id || uid(), a: u.a, b: u.b, status: u.status === 'former' ? 'former' : 'together' }));
  return out;
}

let data = clean(readStore(KEY));
let prefs = Object.assign({ me: null, contributor: '' }, readStore(PREFS) || {});
let selected = null;
let view = { x: 0, y: 0, k: 1 };
let graph = { pos: {}, unions: [], w: 0, h: 0 };

function save() {
  if (!writeStore(KEY, data)) flash('Could not save on this device. Storage may be full; photos take the most room.');
  writeStore(PREFS, prefs);
}

/* ---------- people and kinship ---------- */

const P = (id) => data.people[id];
const all = () => Object.values(data.people);
const fullName = (p) => [p.given, p.family].filter(Boolean).join(' ') || 'Name not known';
const initials = (p) => [p.given, p.family].filter(Boolean).map((s) => s.trim()[0]).join('').slice(0, 2).toUpperCase() || '?';
const childrenOf = (id) => all().filter((p) => p.parents.includes(id));
const partnersOf = (id) => data.partnerships.filter((u) => u.a === id || u.b === id).map((u) => ({ u, id: u.a === id ? u.b : u.a }));
function siblingsOf(id) {
  const me = P(id);
  if (!me.parents.length) return [];
  return all().filter((p) => p.id !== id && p.parents.some((x) => me.parents.includes(x)));
}

function ancestors(id) {
  // Map of ancestor id -> generations up (the person themself is 0).
  const dist = new Map([[id, 0]]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift();
    for (const par of P(cur)?.parents || []) {
      if (!dist.has(par)) { dist.set(par, dist.get(cur) + 1); queue.push(par); }
    }
  }
  return dist;
}
function descendants(id) {
  const seen = new Set();
  const queue = [id];
  while (queue.length) {
    for (const c of childrenOf(queue.shift())) if (!seen.has(c.id)) { seen.add(c.id); queue.push(c.id); }
  }
  return seen;
}

const word = (p, f, m, n) => (p.sex === 'f' ? f : p.sex === 'm' ? m : n);
const greats = (n) => (n <= 0 ? '' : n === 1 ? 'great-' : n + 'x great-');
const ordinal = (n) => ['', 'first', 'second', 'third', 'fourth', 'fifth'][n] || n + 'th';

function bloodTerm(fromId, toId) {
  // English kinship term for `to` as seen from `from`, or '' if no shared ancestor.
  const A = ancestors(fromId), B = ancestors(toId);
  let best = null;
  for (const [id, da] of A) {
    if (!B.has(id)) continue;
    const db = B.get(id);
    if (!best || da + db < best.da + best.db) best = { da, db };
  }
  if (!best) return '';
  const { da, db } = best;
  const t = P(toId);
  if (db === 0) return da === 1 ? word(t, 'mother', 'father', 'parent') : greats(da - 2) + word(t, 'grandmother', 'grandfather', 'grandparent');
  if (da === 0) return db === 1 ? word(t, 'daughter', 'son', 'child') : greats(db - 2) + word(t, 'granddaughter', 'grandson', 'grandchild');
  if (da === 1 && db === 1) {
    const a = P(fromId).parents, b = t.parents;
    const shared = a.filter((x) => b.includes(x)).length;
    const half = shared === 1 && a.length === 2 && b.length === 2;
    return (half ? 'half-' : '') + word(t, 'sister', 'brother', 'sibling');
  }
  if (db === 1) return greats(da - 2) + word(t, 'aunt', 'uncle', 'aunt or uncle');
  if (da === 1) return greats(db - 2) + word(t, 'niece', 'nephew', 'niece or nephew');
  const degree = Math.min(da, db) - 1, removed = Math.abs(da - db);
  return ordinal(degree) + ' cousin' + (removed ? (removed === 1 ? ' once' : removed === 2 ? ' twice' : ' ' + removed + ' times') + ' removed' : '');
}

function relationToMe(id) {
  const me = prefs.me;
  if (!me || !P(me)) return '';
  if (id === me) return 'This is you';
  const t = P(id);
  const mine = partnersOf(me);
  const direct = mine.find((x) => x.id === id);
  if (direct) return 'Your ' + (direct.u.status === 'former' ? 'former ' : '') + word(t, 'wife', 'husband', 'partner');
  const blood = bloodTerm(me, id);
  if (blood) return 'Your ' + blood;
  for (const x of partnersOf(id)) {
    const via = bloodTerm(me, x.id);
    if (via) return word(t, 'Wife', 'Husband', 'Partner') + ' of your ' + via;
  }
  for (const x of mine) {
    const via = bloodTerm(x.id, id);
    if (via) return 'Your ' + word(P(x.id), "wife's", "husband's", "partner's") + ' ' + via;
  }
  return '';
}

function years(p) {
  const b = p.birthYear ? (p.birthApprox ? 'c. ' : '') + p.birthYear : '';
  if (p.deceased) return (b || '?') + ' to ' + (p.deathYear || '?');
  return b ? (p.birthApprox ? 'born ' : 'b. ') + b : '';
}
function age(p) {
  if (!p.birthYear) return '';
  const end = p.deceased ? p.deathYear : thisYear;
  if (!end || end < p.birthYear) return '';
  return 'about ' + (end - p.birthYear) + (p.deceased ? ' at death' : '');
}

/* ---------- layout ---------- */

function seating() {
  // Starting order for the layout: oldest generations first, and someone with
  // several partners placed between them, so partners tend to sit side by side.
  const depth = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    return Math.max(0, ...P(id).parents.map((x) => 1 + depth(x, seen)));
  };
  const order = [], done = new Set();
  const put = (id) => { if (!done.has(id)) { done.add(id); order.push(id); } };
  const byAge = (x, y) => (x.birthYear || 9999) - (y.birthYear || 9999);
  for (const p of all().sort((x, y) => depth(x.id) - depth(y.id) || byAge(x, y))) {
    if (done.has(p.id)) continue;
    const mates = partnersOf(p.id).map((x) => P(x.id)).filter((x) => !done.has(x.id)).sort(byAge);
    if (mates.length > 1) put(mates.shift().id);
    put(p.id);
    mates.forEach((x) => put(x.id));
  }
  return order;
}

function buildGraph() {
  const unions = new Map();
  const union = (ids) => {
    const key = [...ids].sort().join('|');
    if (!unions.has(key)) unions.set(key, { id: 'u:' + key, partners: [...ids], children: [], former: false });
    return unions.get(key);
  };
  for (const u of data.partnerships) union([u.a, u.b]).former = u.status === 'former';
  for (const p of all()) if (p.parents.length) union(p.parents).children.push(p.id);

  // dagre settles on different arrangements depending on the order it is given
  // people in, so try a few orders and keep the one with the least sideways travel.
  const list = [...unions.values()];
  const base = seating();
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tries = base.length > 250 ? 1 : base.length > 80 ? 6 : 24;
  let best = null;
  for (let t = 0; t < tries; t++) {
    const order = t === 0 ? base : [...base].sort(() => rand() - 0.5);
    const us = t === 0 ? list : [...list].sort(() => rand() - 0.5);
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'TB', nodesep: 30, ranksep: 58, marginx: 40, marginy: 40 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const id of order) g.setNode(id, { width: W, height: H });
    for (const u of us) {
      g.setNode(u.id, { width: 10, height: 10 });
      for (const a of u.partners) g.setEdge(a, u.id, { weight: 4 });
      for (const c of u.children) g.setEdge(u.id, c, { weight: 1 });
    }
    dagre.layout(g);
    let score = 0;
    for (const e of g.edges()) score += Math.abs(g.node(e.v).x - g.node(e.w).x);
    if (!best || score < best.score - 0.5) best = { g, score };
  }

  const g = best.g;
  const pos = {};
  for (const id of g.nodes()) { const n = g.node(id); pos[id] = { x: n.x, y: n.y }; }
  const info = g.graph();
  const size = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
  graph = { pos, unions: list, w: size(info.width), h: size(info.height), colour: lineColours(list), lane: lanes(list, pos) };
}

function lineColours(unions) {
  // Each household (a couple, or a single parent, and their children) gets a line colour.
  // Households that share a person never share a colour.
  const hash = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const touches = (u, v) => [...u.partners, ...u.children].some((id) => v.partners.includes(id) || v.children.includes(id));
  const colour = new Map();
  for (const u of [...unions].sort((x, y) => x.id.localeCompare(y.id))) {
    const near = new Set(unions.filter((v) => v !== u && colour.has(v.id) && touches(u, v)).map((v) => colour.get(v.id)));
    let i = hash(u.id) % LINES.length;
    for (let n = 0; n < LINES.length && near.has(i); n++) i = (i + 1) % LINES.length;
    colour.set(u.id, i);
  }
  return new Map([...colour].map(([k, i]) => [k, LINES[i]]));
}

function lanes(unions, pos) {
  // Households in the same row run their sideways track at slightly different heights,
  // so two lines never lie on top of each other.
  const rows = new Map();
  for (const u of unions) {
    const y = Math.round(pos[u.id].y);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(u);
  }
  const lane = new Map();
  for (const row of rows.values()) {
    row.sort((x, y) => pos[x.id].x - pos[y.id].x);
    const step = Math.min(9, 40 / row.length);
    row.forEach((u, i) => lane.set(u.id, (i - (row.length - 1) / 2) * step));
  }
  return lane;
}

/* ---------- drawing ---------- */

const vp = $('#viewport'), world = $('#world'), cardsEl = $('#cards'), edgesEl = $('#edges'), panel = $('#panel');

function applyView() { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; }

function avatar(p, big) {
  const style = p.photo ? ` style="background-image:url('${esc(p.photo)}')"` : '';
  return `<div class="avatar${big ? ' big' : ''}"${style}>${p.photo ? '' : esc(initials(p))}</div>`;
}

function route(pts, r = 12) {
  // A path through right-angled points with each corner cut at 45 degrees, as on a transit map.
  const p = pts.filter((q, i) => i === 0 || Math.abs(q.x - pts[i - 1].x) + Math.abs(q.y - pts[i - 1].y) > 0.5);
  if (p.length < 2) return '';
  const f = (n) => Math.round(n * 10) / 10;
  let d = `M${f(p[0].x)} ${f(p[0].y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.y - a.y), l2 = Math.hypot(c.x - b.x, c.y - b.y);
    const k = Math.min(r, l1 / 2, l2 / 2);
    d += `L${f(b.x - (b.x - a.x) / l1 * k)} ${f(b.y - (b.y - a.y) / l1 * k)}L${f(b.x + (c.x - b.x) / l2 * k)} ${f(b.y + (c.y - b.y) / l2 * k)}`;
  }
  const z = p[p.length - 1];
  return d + `L${f(z.x)} ${f(z.y)}`;
}

function homeColour(id) {
  // The line a person was born on, or failing that the first household they started.
  const u = graph.unions.find((x) => x.children.includes(id)) || graph.unions.find((x) => x.partners.includes(id));
  return u ? graph.colour.get(u.id) : '#1b1b1d';
}

function render() {
  const people = all();
  $('#familyName').textContent = data.familyName;
  document.title = data.familyName + ' · Family map';
  $('#empty').hidden = people.length > 0;
  document.querySelector('.zoom').hidden = people.length === 0;
  if (selected && !P(selected)) selected = null;

  buildGraph();
  const { pos, unions } = graph;

  cardsEl.innerHTML = people.map((p) => {
    const at = pos[p.id];
    const sub = years(p) || p.place || '';
    return `<div class="card${p.id === selected ? ' sel' : ''}${p.deceased ? ' gone' : ''}" data-id="${esc(p.id)}" style="left:${at.x - W / 2}px;top:${at.y - H / 2}px">
      ${p.id === prefs.me ? '<span class="me">You are here</span>' : ''}
      ${avatar(p)}
      <div class="txt"><div class="nm">${esc(fullName(p))}</div><div class="sub">${esc(sub)}</div></div>
    </div>`;
  }).join('');

  let under = '', over = '';
  for (const u of unions) {
    const ux = pos[u.id].x, ly = pos[u.id].y + graph.lane.get(u.id);
    const colour = graph.colour.get(u.id);
    const state = !selected ? '' : u.partners.includes(selected) || u.children.includes(selected) ? ' on' : ' off';
    const top = Math.min(...u.children.map((k) => pos[k].y - R), Infinity);
    const bus = ly + Math.max(14, (top - ly) / 2) + graph.lane.get(u.id) * 0.6;
    const legs = [
      ...u.partners.map((a) => ({ d: route([{ x: pos[a].x + SX, y: pos[a].y + R }, { x: pos[a].x + SX, y: ly }, { x: ux, y: ly }]), former: u.former })),
      ...u.children.map((k) => ({ d: route([{ x: ux, y: ly }, { x: ux, y: bus }, { x: pos[k].x + SX, y: bus }, { x: pos[k].x + SX, y: pos[k].y - R }]) })),
    ].filter((l) => l.d);
    // All white outlines go underneath all lines, so lines sharing a station don't cut each other.
    under += `<g class="line${state}">${legs.map((l) => `<path class="casing" d="${l.d}"/>`).join('')}</g>`;
    over += `<g class="line${state}" style="--c:${colour}">${legs.map((l) => `<path class="track${l.former ? ' former' : ''}" d="${l.d}"/>`).join('')}`;
    if (u.partners.length > 1 || u.children.length) over += `<circle class="joint" cx="${ux}" cy="${ly}" r="5"/>`;
    over += '</g>';
  }
  const svg = under + over;
  edgesEl.setAttribute('width', graph.w);
  edgesEl.setAttribute('height', graph.h);
  edgesEl.innerHTML = svg;

  renderPanel();
  applyView();
}

function chip(id, extra) { return `<button class="chip" data-go="${esc(id)}">${esc(fullName(P(id)))}${extra ? ' <small>' + esc(extra) + '</small>' : ''}</button>`; }

function renderPanel() {
  const p = selected && P(selected);
  panel.hidden = !p;
  if (!p) { panel.innerHTML = ''; return; }
  const rel = relationToMe(p.id);
  const rows = [
    ['Known as', p.nick],
    ['Born', p.birthYear ? (p.birthApprox ? 'around ' : '') + p.birthYear : ''],
    ['Died', p.deceased ? (p.deathYear || 'year not known') : ''],
    ['Age', age(p)],
    ['Home area', p.place],
    ['Clan', p.clan],
  ].filter((r) => r[1]);
  const group = (title, html) => (html ? `<h3>${title}</h3><div class="chips">${html}</div>` : '');
  const parents = p.parents.map((id) => `<span class="pair">${chip(id)}<button class="chip x" data-unparent="${esc(id)}" title="Remove this link">&times;</button></span>`).join('');
  const partners = partnersOf(p.id).map((x) => `<span class="pair">${chip(x.id, x.u.status === 'former' ? 'former' : '')}<button class="chip x" data-unpartner="${esc(x.u.id)}" title="Remove this link">&times;</button></span>`).join('');
  const sibs = siblingsOf(p.id).map((s) => chip(s.id)).join('');
  const kids = childrenOf(p.id).map((c) => chip(c.id)).join('');

  panel.style.setProperty('--home', homeColour(p.id));
  panel.innerHTML = `
    <button class="btn close" data-act="close" aria-label="Close">Close</button>
    <div class="head">${avatar(p, true)}<div><h2>${esc(fullName(p))}</h2>${rel ? `<div class="rel">${esc(rel)}</div>` : ''}</div></div>
    ${rows.length ? '<dl>' + rows.map((r) => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('') + '</dl>' : ''}
    ${p.story ? `<div class="story">${esc(p.story)}</div>` : ''}
    ${p.toldBy ? `<div class="told">Source: ${esc(p.toldBy)}</div>` : ''}
    ${group('Parents', parents)}${group('Partners', partners)}${group('Brothers and sisters', sibs)}${group('Children', kids)}
    <h3>Add to the map</h3>
    <div class="grid2">
      <button class="btn" data-act="parent"${p.parents.length >= 2 ? ' disabled' : ''}>+ Parent</button>
      <button class="btn" data-act="partner">+ Partner</button>
      <button class="btn" data-act="child">+ Child</button>
      <button class="btn" data-act="sibling"${p.parents.length ? '' : ' disabled title="Add a parent first"'}>+ Brother or sister</button>
      <button class="btn primary wide" data-act="edit">Edit details, story and photo</button>
      ${p.id === prefs.me ? '' : '<button class="btn wide" data-act="me">This is me</button>'}
      <button class="btn danger wide" data-act="delete">Remove from the map</button>
    </div>
    ${p.updatedBy || p.updatedAt ? `<p class="stamp">Last changed${p.updatedBy ? ' by ' + esc(p.updatedBy) : ''}${p.updatedAt ? ' on ' + new Date(p.updatedAt).toLocaleDateString('en-GB') : ''}</p>` : ''}`;
}

/* ---------- moving around the map ---------- */

function zoomAt(cx, cy, factor) {
  const k = Math.min(2.5, Math.max(0.15, view.k * factor));
  view.x = cx - (cx - view.x) * (k / view.k);
  view.y = cy - (cy - view.y) * (k / view.k);
  view.k = k;
  applyView();
}
function clearArea() {
  // The part of the map not covered by the details sheet (on phones the sheet sits over the map).
  const r = vp.getBoundingClientRect();
  let height = r.height;
  if (!panel.hidden && getComputedStyle(panel).position === 'absolute') height = Math.max(120, panel.getBoundingClientRect().top - r.top);
  return { width: r.width, height };
}
function fit() {
  const r = clearArea();
  if (!graph.w || !r.width) return;
  const k = Math.min(r.width / graph.w, r.height / graph.h, 1);
  view = { k, x: (r.width - graph.w * k) / 2, y: (r.height - graph.h * k) / 2 };
  applyView();
}
function centreOn(id) {
  const at = graph.pos[id];
  if (!at) return;
  const r = clearArea();
  if (view.k < 0.6) view.k = 0.9;
  view.x = r.width / 2 - at.x * view.k;
  view.y = r.height / 2 - at.y * view.k;
  applyView();
}
function select(id, centre) {
  selected = id;
  render();
  if (id && centre) centreOn(id);
}

const pointers = new Map();
let travelled = 0, downTarget = null, lastPinch = null;
const local = (e) => { const r = vp.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

vp.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.zoom, #empty')) return;
  if (!pointers.size) { travelled = 0; downTarget = e.target; }
  pointers.set(e.pointerId, local(e));
  lastPinch = null;
  try { vp.setPointerCapture(e.pointerId); } catch {}
});
vp.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId), now = local(e);
  pointers.set(e.pointerId, now);
  if (pointers.size === 1) {
    travelled += Math.abs(now.x - prev.x) + Math.abs(now.y - prev.y);
    if (travelled > 6) vp.classList.add('dragging');
    view.x += now.x - prev.x;
    view.y += now.y - prev.y;
    applyView();
  } else if (pointers.size === 2) {
    travelled = 99;
    const [a, b] = [...pointers.values()];
    const pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (lastPinch && lastPinch.d > 0) {
      view.x += pinch.x - lastPinch.x;
      view.y += pinch.y - lastPinch.y;
      zoomAt(pinch.x, pinch.y, pinch.d / lastPinch.d);
    }
    lastPinch = pinch;
  }
});
function release(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  lastPinch = null;
  if (pointers.size) return;
  vp.classList.remove('dragging');
  if (e.type === 'pointerup' && travelled <= 6) {
    const card = downTarget && downTarget.closest && downTarget.closest('.card');
    const sheet = getComputedStyle(panel).position === 'absolute';
    select(card ? card.dataset.id : null, sheet);
  }
}
vp.addEventListener('pointerup', release);
vp.addEventListener('pointercancel', release);
vp.addEventListener('wheel', (e) => {
  e.preventDefault();
  const at = local(e);
  zoomAt(at.x, at.y, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });

const mid = () => { const r = vp.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
$('#zoomIn').onclick = () => zoomAt(...mid(), 1.25);
$('#zoomOut').onclick = () => zoomAt(...mid(), 0.8);
$('#zoomFit').onclick = fit;

/* ---------- small helpers: messages and confirmation ---------- */

function flash(msg) {
  const n = document.createElement('div');
  n.textContent = msg;
  n.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#2b2118;color:#fff;padding:.6em 1em;border-radius:10px;z-index:99;max-width:90vw';
  document.body.append(n);
  setTimeout(() => n.remove(), 5000);
}
function confirmBox(msg, okLabel) {
  const dlg = $('#confirmDlg');
  $('#confirmMsg').textContent = msg;
  $('#confirmOk').textContent = okLabel || 'Yes';
  dlg.returnValue = 'no';
  dlg.showModal();
  return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true }));
}

/* ---------- add and edit ---------- */

const dlg = $('#personDlg');
const F = (id) => $('#f_' + id);
let ctx = null;       // { mode, anchor }
let photoData = null; // data URL chosen in the open form, '' to remove, null to leave unchanged

const TITLES = { new: 'Add a person', edit: 'Edit', parent: 'Add a parent of', partner: 'Add a partner of', child: 'Add a child of', sibling: 'Add a brother or sister of' };

function candidates(mode, anchor) {
  const a = P(anchor);
  let bar = new Set([anchor]);
  if (mode === 'parent') bar = new Set([anchor, ...a.parents, ...descendants(anchor)]);
  if (mode === 'child') bar = new Set([...ancestors(anchor).keys(), ...childrenOf(anchor).map((c) => c.id)]);
  if (mode === 'partner') bar = new Set([anchor, ...partnersOf(anchor).map((x) => x.id)]);
  return all()
    .filter((p) => !bar.has(p.id) && !(mode === 'child' && p.parents.length >= 2))
    .sort((x, y) => fullName(x).localeCompare(fullName(y)));
}

function openForm(mode, anchor) {
  ctx = { mode, anchor };
  photoData = null;
  const a = anchor && P(anchor);
  const p = mode === 'edit' ? a : {};
  $('#personForm').reset();
  $('#formTitle').textContent = TITLES[mode] + (a ? ' ' + fullName(a) : '');
  $('#formError').hidden = true;

  const linkable = ['parent', 'partner', 'child'].includes(mode) ? candidates(mode, anchor) : [];
  $('#whoRow').hidden = !linkable.length;
  F('existing').innerHTML = linkable.map((x) => `<option value="${esc(x.id)}">${esc(fullName(x))}${years(x) ? ' (' + esc(years(x)) + ')' : ''}</option>`).join('');

  const partners = mode === 'child' ? partnersOf(anchor) : [];
  $('#otherParentRow').hidden = mode !== 'child';
  F('otherParent').innerHTML = '<option value="">Not known or not recorded</option>' +
    partners.map((x) => `<option value="${esc(x.id)}">${esc(fullName(P(x.id)))}</option>`).join('');
  if (partners.length === 1) F('otherParent').value = partners[0].id;
  $('#statusRow').hidden = mode !== 'partner';

  for (const k of ['given', 'family', 'nick', 'sex', 'birthYear', 'deathYear', 'place', 'clan', 'story', 'toldBy']) F(k).value = p[k] ?? '';
  F('birthApprox').checked = !!p.birthApprox;
  F('deceased').checked = !!p.deceased;
  if (mode === 'sibling' && a.family) F('family').value = '';
  showPhoto(p.photo || '');
  syncForm();
  dlg.showModal();
}

function syncForm() {
  const existing = !$('#whoRow').hidden && $('#personForm').elements.who.value === 'existing';
  $('#existingRow').hidden = !existing;
  $('#newFields').hidden = existing;
  F('deathYear').disabled = !F('deceased').checked;
}
function showPhoto(src) {
  $('#photoPreview').innerHTML = src
    ? `<div class="avatar big" style="background-image:url('${esc(src)}')"></div><button type="button" class="btn" id="photoRemove">Remove photo</button>`
    : '';
}

function shrink(file) {
  // Photos are reduced to a small square-ish JPEG so they stay light on slow connections.
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 320, s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
    img.src = url;
  });
}

F('photo').addEventListener('change', async () => {
  const file = F('photo').files[0];
  if (!file) return;
  try { photoData = await shrink(file); showPhoto(photoData); }
  catch { formError('That photo could not be read. Try a JPEG or PNG.'); }
});
$('#photoPreview').addEventListener('click', (e) => { if (e.target.id === 'photoRemove') { photoData = ''; F('photo').value = ''; showPhoto(''); } });
$('#personForm').addEventListener('change', syncForm);
$('#formCancel').onclick = () => dlg.close();

function formError(msg) { const el = $('#formError'); el.textContent = msg; el.hidden = false; }
function year(id, label) {
  const raw = F(id).value.trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!/^\d{4}$/.test(raw) || n < 1500 || n > thisYear) throw new Error(label + ' should be a four-digit year, no later than ' + thisYear + '.');
  return n;
}
function stamp(p) { p.updatedAt = new Date().toISOString(); p.updatedBy = prefs.contributor || ''; }

function readFields(p) {
  const birthYear = year('birthYear', 'Year born');
  const deceased = F('deceased').checked;
  const deathYear = deceased ? year('deathYear', 'Year of death') : null;
  if (birthYear && deathYear && deathYear < birthYear) throw new Error('The year of death is before the year of birth.');
  const given = F('given').value.trim(), family = F('family').value.trim(), nick = F('nick').value.trim();
  if (!given && !family && !nick) throw new Error('Give at least one name. A nickname is enough to start.');
  Object.assign(p, {
    given, family, nick,
    sex: F('sex').value,
    birthYear, birthApprox: !!birthYear && F('birthApprox').checked,
    deceased, deathYear,
    place: F('place').value.trim(), clan: F('clan').value.trim(),
    story: F('story').value.trim(), toldBy: F('toldBy').value.trim(),
  });
  if (photoData !== null) p.photo = photoData;
  stamp(p);
  return p;
}

function link(mode, anchor, otherId) {
  const a = P(anchor), o = P(otherId);
  if (mode === 'parent') {
    if (a.parents.length >= 2) throw new Error(fullName(a) + ' already has two parents recorded.');
    a.parents.push(otherId);
  } else if (mode === 'child') {
    const second = F('otherParent').value;
    for (const par of [anchor, second]) if (par && par !== otherId && !o.parents.includes(par) && o.parents.length < 2) o.parents.push(par);
  } else if (mode === 'partner') {
    data.partnerships.push({ id: uid(), a: anchor, b: otherId, status: F('status').value });
  } else if (mode === 'sibling') {
    o.parents = [...a.parents];
  }
}

$('#personForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const { mode, anchor } = ctx;
  try {
    let id;
    if (mode === 'edit') {
      readFields(P(anchor));
      id = anchor;
    } else if (!$('#existingRow').hidden) {
      id = F('existing').value;
      if (!id) throw new Error('Choose a person.');
      link(mode, anchor, id);
      stamp(P(anchor));
    } else {
      const p = readFields({ id: uid(), parents: [] });
      data.people[p.id] = p;
      if (mode !== 'new') link(mode, anchor, p.id);
      if (ctx.asMe) prefs.me = p.id;
      id = p.id;
    }
    save();
    dlg.close();
    const first = all().length === 1;
    select(id, false);
    if (first) fit(); else centreOn(id);
  } catch (err) {
    formError(err.message);
  }
});

/* ---------- panel actions ---------- */

panel.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !selected) return;
  const p = P(selected);
  if (b.dataset.go) return select(b.dataset.go, true);
  if (b.dataset.unparent) {
    if (!(await confirmBox(`Remove ${fullName(P(b.dataset.unparent))} as a parent of ${fullName(p)}? Both people stay on the map.`, 'Remove link'))) return;
    p.parents = p.parents.filter((x) => x !== b.dataset.unparent);
    stamp(p); save(); return render();
  }
  if (b.dataset.unpartner) {
    if (!(await confirmBox('Remove this partner link? Both people stay on the map.', 'Remove link'))) return;
    data.partnerships = data.partnerships.filter((u) => u.id !== b.dataset.unpartner);
    save(); return render();
  }
  const act = b.dataset.act;
  if (act === 'close') return select(null);
  if (act === 'me') { prefs.me = selected; save(); return render(); }
  if (act === 'delete') {
    if (!(await confirmBox(`Remove ${fullName(p)} from the map? Their details, story and links will be deleted.`, 'Remove'))) return;
    const id = selected;
    delete data.people[id];
    for (const q of all()) q.parents = q.parents.filter((x) => x !== id);
    data.partnerships = data.partnerships.filter((u) => u.a !== id && u.b !== id);
    if (prefs.me === id) prefs.me = null;
    save(); return select(null);
  }
  if (TITLES[act]) openForm(act, selected);
});

/* ---------- top bar, search, menu ---------- */

$('#addBtn').onclick = () => openForm('new');
$('#startMe').onclick = () => { openForm('new'); ctx.asMe = true; $('#formTitle').textContent = 'Start with yourself'; };

const results = $('#results'), search = $('#search');
search.addEventListener('input', () => {
  const q = search.value.trim().toLowerCase();
  const hits = q ? all().filter((p) => [p.given, p.family, p.nick, p.place, p.clan].join(' ').toLowerCase().includes(q)).slice(0, 12) : [];
  results.hidden = !q;
  results.innerHTML = hits.length
    ? hits.map((p) => `<li data-id="${esc(p.id)}">${esc(fullName(p))} <small>${esc([p.nick, years(p), p.place].filter(Boolean).join(' · '))}</small></li>`).join('')
    : '<li><small>No one by that name yet</small></li>';
});
results.addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  search.value = ''; results.hidden = true;
  select(li.dataset.id, true);
});
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) results.hidden = true; });

const menu = $('#menuDlg');
function openMenu() {
  $('#m_family').value = data.familyName;
  $('#m_contributor').value = prefs.contributor;
  menu.showModal();
}
$('#menuBtn').onclick = openMenu;
$('#familyName').onclick = openMenu;
menu.addEventListener('close', () => {
  data.familyName = $('#m_family').value.trim() || 'Our family';
  prefs.contributor = $('#m_contributor').value.trim();
  save(); render();
});

$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (data.familyName.replace(/[^\w]+/g, '-') || 'family') + '-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let incoming;
  try { incoming = clean(JSON.parse(await file.text())); } catch { incoming = null; }
  if (!incoming || !Object.keys(incoming.people).length) return flash('That file does not look like a family map backup.');
  menu.close();
  if (all().length && !(await confirmBox('Opening this backup replaces the family currently on this device. Continue?', 'Replace'))) return;
  replaceAll(incoming);
});
$('#exampleBtn').onclick = $('#loadExample').onclick = async () => {
  if (menu.open) menu.close();
  if (all().length && !(await confirmBox('Loading the example replaces the family currently on this device. Continue?', 'Replace'))) return;
  const ex = example();
  replaceAll(ex.data, ex.me);
};
$('#clearBtn').onclick = async () => {
  menu.close();
  if (await confirmBox('Delete every person and link on this device? This cannot be undone unless you have a backup file.', 'Delete everything')) replaceAll(blank());
};

function replaceAll(next, me) {
  data = next;
  prefs.me = me && data.people[me] ? me : null;
  selected = null;
  save(); render(); fit();
}

/* ---------- example family (invented, for trying the map out) ---------- */

function example() {
  const d = blank();
  d.familyName = 'Example: the family of Kamau Njoroge';
  const add = (id, given, family, sex, birthYear, extra = {}) => { d.people[id] = { id, given, family, nick: '', sex, birthYear, birthApprox: false, deceased: false, deathYear: null, place: '', clan: '', story: '', toldBy: '', parents: [], ...extra }; };
  add('kamau', 'Kamau', 'Njoroge', 'm', 1930, { birthApprox: true, deceased: true, deathYear: 1998, place: 'Murang\'a', story: 'Kept goats and later a small tea plot. Remembered for walking to Nairobi to look for work as a young man.', toldBy: 'Invented example' });
  add('wanjiru', 'Wanjiru', 'Kamau', 'f', 1935, { birthApprox: true, deceased: true, deathYear: 2011, place: 'Murang\'a', story: 'First wife. Known for her singing at family gatherings.', toldBy: 'Invented example' });
  add('nyambura', 'Nyambura', 'Kamau', 'f', 1942, { birthApprox: true, place: 'Murang\'a' });
  add('mwangi', 'Mwangi', 'Kamau', 'm', 1956, { parents: ['kamau', 'wanjiru'], place: 'Nairobi' });
  add('wairimu', 'Wairimu', 'Kamau', 'f', 1959, { parents: ['kamau', 'wanjiru'], place: 'Nakuru' });
  add('njeri', 'Njeri', 'Kamau', 'f', 1965, { parents: ['kamau', 'nyambura'], place: 'Thika' });
  add('akinyi', 'Akinyi', 'Odhiambo', 'f', 1960, { place: 'Kisumu, then Nairobi' });
  add('kiprono', 'Kiprono', 'Cheruiyot', 'm', 1955, { place: 'Kericho' });
  add('ciru', 'Wanjiru', 'Mwangi', 'f', 1985, { nick: 'Ciru', parents: ['mwangi', 'akinyi'], place: 'Nairobi', story: 'Named after her father\'s mother.' });
  add('kamau2', 'Kamau', 'Mwangi', 'm', 1988, { parents: ['mwangi', 'akinyi'], place: 'Mombasa' });
  add('chebet', 'Chebet', 'Kiprono', 'f', 1987, { parents: ['wairimu', 'kiprono'], place: 'Nakuru' });
  d.partnerships = [
    { id: 'u1', a: 'kamau', b: 'wanjiru', status: 'together' },
    { id: 'u2', a: 'kamau', b: 'nyambura', status: 'together' },
    { id: 'u3', a: 'mwangi', b: 'akinyi', status: 'together' },
    { id: 'u4', a: 'wairimu', b: 'kiprono', status: 'together' },
  ];
  return { data: d, me: 'ciru' };
}

/* ---------- start ---------- */

addEventListener('resize', () => applyView());
render();
fit();
window.familyMap = { get data() { return data; }, relationToMe };
})();
