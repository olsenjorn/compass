/* Planlegger: ruter dag for dag. Start (hjem/hotell/fly) = 1, kunder i klikkrekkefølge, hotell til slutt.
   Kjøretid fra OSRM (vei, inkl. ferger), med anslag som reserve. Lagres i public.ruteplaner. */
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d } catch (e) { return d } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { } }
};
const KK = () => window.KK;

const FLYPLASSER = [
  ["TOS", "Tromsø lufthavn", 69.6833, 18.9189], ["BOO", "Bodø lufthavn", 67.2692, 14.3653], ["EVE", "Harstad/Narvik lufthavn Evenes", 68.4913, 16.6781],
  ["BDU", "Bardufoss lufthavn", 69.0558, 18.5404], ["ANX", "Andøya lufthavn", 69.2925, 16.1442], ["SVJ", "Svolvær lufthavn", 68.2433, 14.6692],
  ["LKN", "Leknes lufthavn", 68.1525, 13.6094], ["SKN", "Stokmarknes lufthavn", 68.5788, 15.0334], ["SOJ", "Sørkjosen lufthavn", 69.7868, 20.9594],
  ["ALF", "Alta lufthavn", 69.9761, 23.3717], ["HFT", "Hammerfest lufthavn", 70.6797, 23.6686], ["LKL", "Lakselv lufthavn", 70.0688, 24.9735],
  ["KKN", "Kirkenes lufthavn", 69.7258, 29.8913], ["VDS", "Vadsø lufthavn", 70.0653, 29.8447], ["MQN", "Mo i Rana lufthavn", 66.3639, 14.3014],
  ["MJF", "Mosjøen lufthavn", 65.784, 13.2149], ["SSJ", "Sandnessjøen lufthavn", 65.9568, 12.4689], ["BNN", "Brønnøysund lufthavn", 65.4611, 12.2175],
  ["LYR", "Svalbard lufthavn", 78.2461, 15.4656],
  ["SVG", "Stavanger lufthavn Sola", 58.8767, 5.6378], ["HAU", "Haugesund lufthavn Karmøy", 59.3453, 5.2084]
];
const JORN_HOME = "Eidhaugsvingen 6, 9105 Kvaløya";
const prof = () => (window.KKProfil && window.KKProfil.p) || {};
// Sist brukte hjemmeadresse i nettleseren, knyttet til innlogget bruker (deles ikke mellom brukere på samme maskin)
const homeKey = () => "kk_home:" + ((me() && me().epost) || "");
// Hjemmeadresse fra profilen; ellers sist brukte hjem, ellers sentrum i brukerens område
const homeOf = () => {
  const h = prof().hjem; if (h && h.lat != null) return { adresse: h.adresse, lat: h.lat, lon: h.lon };
  const s = store.get(homeKey(), null); if (s && s.lat != null) return s;
  const K = window.KK, O = K && K.OMRAADER && K.OMRAADER[K.mittOmraade()];
  return O ? { ...O.hjem } : { adresse: "Tromsø sentrum", lat: 69.6496, lon: 18.956 };
};
const DEFAULT_HOME_TXT = () => (me().epost === "jorn.winge@lindab.com" ? JORN_HOME : homeOf().adresse);
const PAUSE_ETTER = 240, PAUSE_MIN = 30;           // 30 min pause per påbegynte 4 timer sammenhengende kjøring (4 t, 8 t …)
const FLY_BUFFER = { leiebil: 20, taxi: 10 };
const FLY_RETUR = { leiebil: 60, taxi: 45 }; // være på flyplassen så lenge før avgang (levere leiebil / innsjekk)
/* Avtaler midt i dagen. Kontortid kjører til Lindab-avdelingen; de andre skjer der du er. */
const AVT = {
  teams: { l: "Teamsmøte", sym: "T", min: 30 },
  privat: { l: "Privat avtale", sym: "P", min: 60 },
  internt: { l: "Internt møte", sym: "I", min: 60 },
  kontor_harstad: { l: "Kontortid Lindab Harstad", sym: "L", min: 120, avd: "Harstad" },
  kontor_tromso: { l: "Kontortid Lindab Tromsø", sym: "L", min: 120, avd: "Tromsø" },
  sted: { l: "Stopp på sted (flyplass, adresse …)", sym: "S", min: 30, sted: true },
  invitasjon: { l: "Kundemøte med kollega", sym: "K", min: 60, sted: true, skjult: true }
};
const LUNSJ_FRA = 11 * 60, LUNSJ_TIL = 12 * 60 + 30, LUNSJ_MIN = 30;
const isAvt = st => st && st.type === "avtale";
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const ensureUids = p => (p && p.data && p.data.dager || []).forEach(d => (d.stopp || []).forEach(st => { if (!st.uid) st.uid = uid() }));
const avtNavn = st => (st.tittel && st.tittel.trim()) || st.sted || (AVT[st.kat] || {}).l || "Avtale";

/* ---------- tid ---------- */
const ceil15 = v => Math.ceil(Math.round(v) / 15) * 15; // runder opp til nærmeste kvarter
const toMin = s => { const m = String(s || "").match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null };
const hm = v => { if (v == null) return "–"; v = Math.round(v); const d = Math.floor(v / 1440), r = ((v % 1440) + 1440) % 1440; return `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}${d > 0 ? ` (+${d})` : ""}` };
const dur = v => { v = Math.round(v); const h = Math.floor(v / 60), m = v % 60; return h ? `${h} t${m ? ` ${m} min` : ""}` : `${m} min` };
const km = v => `${Math.round(v)} km`;
const dato = s => { try { return new Date(s + "T12:00").toLocaleDateString("nb-NO", { weekday: "short", day: "numeric", month: "short" }) } catch (e) { return s } };
const addDays = (s, n) => { const d = new Date(s + "T12:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) };

/* ---------- kjøretid ---------- */
const RC = new Map(); let lastOsrm = 0, lastVal = 0;
// Polyline med 6 desimaler (Valhalla)
function decode6(str) {
  const out = []; let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5 } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lon += d; else lat += d }
    out.push([lat / 1e6, lon / 1e6]);
  }
  return out;
}
// OSRM finner ikke alltid vegen rundt når det finnes en ferje (f.eks. Svolvær–Sortland via Lofast).
// Valhalla kan sperre ferjer helt, og brukes da som reserve for «kun vei».
async function valhallaUtenFerje(a, b) {
  const wait = Math.max(0, lastVal + 1100 - Date.now()); lastVal = Date.now() + wait;
  if (wait) await new Promise(r => setTimeout(r, wait));
  const body = { locations: [{ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }], costing: "auto", costing_options: { auto: { use_ferry: 0 } }, units: "kilometers", directions_type: "none" };
  const r = await fetch("https://valhalla1.openstreetmap.de/route?json=" + encodeURIComponent(JSON.stringify(body)));
  if (!r.ok) return null;
  const j = await r.json(), t = j.trip; if (!t || t.summary.has_ferry) return null;
  const geom = t.legs.flatMap(l => decode6(l.shape)), step = Math.max(1, Math.floor(geom.length / 400));
  return { min: t.summary.time / 60, km: t.summary.length, geom: geom.filter((_, i) => i % step === 0 || i === geom.length - 1), est: false, ferger: [], kilde: "valhalla" };
}
function hav(a, b) { const R = 6371, t = x => x * Math.PI / 180, dl = t(b[0] - a[0]), dn = t(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)) }
async function leg(a, b, opt = {}) {
  const key = `${a[0].toFixed(4)},${a[1].toFixed(4)}>${b[0].toFixed(4)},${b[1].toFixed(4)}${opt.noFerry ? "|nf" : ""}`;
  if (RC.has(key)) return RC.get(key);
  const p = (async () => {
    if (hav(a, b) < 0.05) return { min: 0, km: 0, geom: [a, b], est: false };
    try {
      const wait = Math.max(0, lastOsrm + 350 - Date.now()); lastOsrm = Date.now() + wait;
      if (wait) await new Promise(r => setTimeout(r, wait));
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=simplified&geometries=geojson&steps=true${opt.noFerry ? "&alternatives=3" : ""}`);
      const j = await r.json();
      const hasFerry = x => (x.legs || []).some(lg => (lg.steps || []).some(st => st.mode === "ferry"));
      const rt = j && j.routes && (opt.noFerry ? j.routes.find(x => !hasFerry(x)) : j.routes[0]);
      if (!rt) {
        if (opt.noFerry && j && j.routes && j.routes.length) { const v = await valhallaUtenFerje(a, b).catch(() => null); return v || { none: true } }
        throw new Error("ingen rute");
      }
      const ferger = [];
      (rt.legs || []).forEach(lg => { let off = 0; const sts = lg.steps || []; sts.forEach((st, i) => {
        if (st.mode === "ferry") { const nx = sts[i + 1]; ferger.push({ navn: st.name || "Ferge", min: Math.round(st.duration / 60), km: Math.round(st.distance / 1000), off: off / 60,
          fra: st.maneuver ? [st.maneuver.location[1], st.maneuver.location[0]] : null, til: nx && nx.maneuver ? [nx.maneuver.location[1], nx.maneuver.location[0]] : null }) }
        off += st.duration;
      }) });
      return { min: rt.duration / 60, km: rt.distance / 1000, geom: rt.geometry.coordinates.map(c => [c[1], c[0]]), est: false, ferger };
    } catch (e) {
      if (opt.noFerry) return { none: true, est: true };
      const d = hav(a, b) * 1.35;
      return { min: d / 65 * 60, km: d, geom: [a, b], est: true };
    }
  })();
  RC.set(key, p);
  const v = await p; if (v.est) RC.delete(key); // prøv igjen neste gang
  if (v.none) return null;
  return v;
}


/* ---------- fergeavganger (Entur) ---------- */
const FERRY_CHECKIN = 10; // være på kaia 10 min før avgang
const ENTUR = "https://api.entur.io/journey-planner/v3/graphql";
const EC = new Map();
async function entur(query, variables) {
  const r = await fetch(ENTUR, { method: "POST", headers: { "Content-Type": "application/json", "ET-Client-Name": "lindab-kundekartnord" }, body: JSON.stringify({ query, variables }) });
  const j = await r.json(); if (j.errors) throw new Error(j.errors[0].message); return j.data;
}
async function quayNear(pt) {
  const key = "q" + pt[0].toFixed(3) + "," + pt[1].toFixed(3);
  if (!EC.has(key)) EC.set(key, entur(`query($lat:Float!,$lon:Float!){ nearest(latitude:$lat, longitude:$lon, maximumDistance:4000, filterByModes:[water], filterByPlaceTypes:[stopPlace], first:1){ edges{ node{ place{ ... on StopPlace { id name } } } } } }`, { lat: pt[0], lon: pt[1] })
    .then(d => { const e = d.nearest.edges[0]; return e ? e.node.place : null }).catch(() => { EC.delete(key); return null }));
  return EC.get(key);
}
// Treff på destinasjon: helst skiltet destinasjon, ellers linjenavnets siste ledd
const goesTo = (c, w) => !w || (c.destinationDisplay && c.destinationDisplay.frontText ? c.destinationDisplay.frontText.toLowerCase().includes(w) : String(c.serviceJourney.line.name).toLowerCase().split(/\s*-\s*/).pop().includes(w));
const kaiNavn = n => String(n || "").replace(/\s*(ferjekai|fergekai|ferjeleie|kai)\b/ig, "").trim();
const word = n => String(n || "").toLowerCase().replace(/\b(ferjekai|fergekai|ferjeleie|kai)\b/g, "").trim().split(/[\s,-]+/)[0];
async function ferryDeparture(f, dateStr, fromMin) {
  if (!f.fra || !dateStr) return null;
  const [from, to] = await Promise.all([quayNear(f.fra), f.til ? quayNear(f.til) : null]);
  if (!from) return null;
  const base = new Date(dateStr + "T00:00:00"), start = new Date(base.getTime() + Math.round(fromMin) * 60000);
  const qStart = new Date(Math.floor(start.getTime() / 600000) * 600000); // spør per 10 minutter
  const key = `d${from.id}|${qStart.toISOString()}`;
  if (!EC.has(key)) EC.set(key, entur(`query($id:String!,$t:DateTime!){ stopPlace(id:$id){ estimatedCalls(startTime:$t, timeRange:86400, numberOfDepartures:20, whiteListedModes:[water]){ expectedDepartureTime destinationDisplay{frontText} serviceJourney{ line{ name } } } } }`, { id: from.id, t: qStart.toISOString() })
    .then(d => d.stopPlace ? d.stopPlace.estimatedCalls : []).catch(() => { EC.delete(key); return [] }));
  const calls = await EC.get(key);
  const w = to ? word(to.name) : "";
  const hit = calls.find(c => new Date(c.expectedDepartureTime) >= start && goesTo(c, w));
  if (!hit) return null;
  return { min: (new Date(hit.expectedDepartureTime) - base) / 60000, linje: hit.serviceJourney.line.name, fraKai: from, tilKai: to };
}

/* ---------- tilstand ---------- */
let open = false, plan = null, plans = [], active = 0, hotelMode = false, readonly = false, saveT = null, computed = [], planLayer = null, hotelLayer = null, delArm = false;
const me = () => (KK().ME || {});
function newPlan() {
  const home = homeOf();
  const d0 = new Date(); d0.setDate(d0.getDate() + 1);
  const P = prof();
  return { id: null, tittel: "Ny rute", laget_av: (me().epost || ""), data: { besokMin: P.besokMin || 60, pause: P.pause !== false, ferge: P.ferge || "auto", fergeVent: 30, lunsjMin: P.lunsjMin || LUNSJ_MIN, dager: [newDay(d0.toISOString().slice(0, 10), { type: "hjem", navn: home.adresse, lat: home.lat, lon: home.lon, kl: P.startKl || "07:00" })] } };
}
function newDay(d, start) { return { dato: d, start, stopp: [], slutt: null } }
const kunde = k => KK().DATA.find(c => c.k === k);

/* ---------- beregning ---------- */
async function ensureHome(day) {
  if (day.start.type === "hjem" && (day.start.lat == null)) {
    const g = await window.KKAdr.geocodeFree(day.start.navn || DEFAULT_HOME_TXT()).catch(() => null);
    if (g) { day.start.lat = g.lat; day.start.lon = g.lon; day.start.navn = `${g.adresse}, ${g.postnr} ${g.poststed}`; store.set(homeKey(), { adresse: day.start.navn, lat: g.lat, lon: g.lon }) }
  }
}
const SYM = { hjem: "⌂", hotell: "H", fly: "✈" };
function mapsUrl(c) {
  const q = c.adr ? [c.n, c.adr, c.pnr && c.ps ? `${c.pnr} ${c.ps}` : c.ps].filter(Boolean).join(", ") : (c.lat != null ? `${c.lat},${c.lon}` : [c.n, c.ps].filter(Boolean).join(", "));
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
}
function avdPt(sted) { const a = (window.KKAvd || []).find(v => v.sted === sted); return a ? [a.lat, a.lon] : null }
function stopPt(st) {
  if (isAvt(st)) { const a = AVT[st.kat]; if (a && a.sted) return st.lat != null ? [st.lat, st.lon] : null; return a && a.avd ? avdPt(a.avd) : null }
  const c = kunde(st.k); return c && c.lat != null ? [c.lat, c.lon] : null;
}
/* ---------- ferge som alternativ: kjør til kai, ta fergen, kjør videre ---------- */
let ferryPairs = null;
function getFerryPairs() {
  const Q = window.KKFerry && window.KKFerry.quays; if (!Q || !Q.length) return null;
  if (ferryPairs && ferryPairs.n === Q.length) return ferryPairs.list;
  const byLine = {};
  Q.forEach(q => (q.l || []).forEach(l => (byLine[l] = byLine[l] || []).push(q)));
  const list = [], seen = new Set();
  Object.entries(byLine).forEach(([line, qs]) => qs.forEach(a => qs.forEach(b => {
    if (a === b) return; const k = a.id + ">" + b.id; if (seen.has(k)) return; seen.add(k);
    list.push({ line, q1: a, q2: b, p1: [a.a, a.o], p2: [b.a, b.o] });
  })));
  ferryPairs = { n: Q.length, list };
  return list;
}
function ferryCandidates(a, b, roadKm) {
  const P = getFerryPairs(); if (!P || roadKm < 15) return [];
  return P.map(p => ({ ...p, s: hav(a, p.p1) + hav(p.p2, b) }))
    .filter(p => p.s < roadKm * 0.75 && hav(a, p.p1) < roadKm && hav(p.p2, b) < roadKm)
    .sort((x, y) => x.s - y.s).slice(0, 2);
}
async function enturTrip(q1, q2, dateStr, fromMin) {
  const base = new Date(dateStr + "T00:00:00"), start = new Date(base.getTime() + Math.round(fromMin) * 60000);
  const key = `t${q1.id}>${q2.id}|${Math.floor(start.getTime() / 300000)}`;
  if (!EC.has(key)) EC.set(key, entur(`query($from:String!,$to:String!,$t:DateTime!){ trip(from:{place:$from}, to:{place:$to}, dateTime:$t, numTripPatterns:2, modes:{accessMode:foot, egressMode:foot, transportModes:[{transportMode:water}]}){ tripPatterns{ legs{ mode expectedStartTime expectedEndTime line{name} } } } }`, { from: q1.id, to: q2.id, t: start.toISOString() })
    .then(d => {
      const ws = (d.trip.tripPatterns || []).map(p => p.legs.filter(l => l.mode === "water")).filter(w => w.length === 1).map(w => w[0]);
      ws.sort((x, y) => new Date(x.expectedEndTime) - new Date(y.expectedEndTime));
      const w = ws[0]; if (!w) return null;
      return { start: (new Date(w.expectedStartTime) - base) / 60000, end: (new Date(w.expectedEndTime) - base) / 60000, linje: w.line ? w.line.name : "" };
    }).catch(() => { EC.delete(key); return null }));
  return EC.get(key);
}
async function computeDay(day, di = 0, hint = {}) {
  await ensureHome(day);
  const D = plan.data, out = { items: [], driveMin: 0, km: 0, visits: 0, est: false, end: null, warn: [], ferger: [] };
  let t = toMin(day.start.kl) ?? 480;
  if (day.start.type === "fly") t += FLY_BUFFER[day.start.transport || "leiebil"] || 15;
  const s = day.start;
  out.items.push({ kind: "start", n: SYM[s.type] || "S", pt: s.lat != null ? [s.lat, s.lon] : null, t });
  let prev = out.items[0].pt, n = 0;
  // Vurderer kjøring (med OSRMs egne ferger), kun vei, og kjøring via fergesamband med ekte avganger. Velger raskest ankomst.
  const evalOsrm = async (L, kind) => {
    const pauses = D.pause ? Math.floor(L.min / PAUSE_ETTER) : 0;
    let extra = 0; const ferger = [];
    for (const f0 of (L.ferger || [])) {
      const f = { ...f0 };
      const atQuay = t + f.off + extra;
      const dep = await ferryDeparture(f, day.dato, atQuay + FERRY_CHECKIN).catch(() => null);
      if (dep) { f.avgang = dep.min; f.linje = dep.linje; f.vent = Math.max(0, dep.min - atQuay); f.fraKai = dep.fraKai; f.tilKai = dep.tilKai; }
      else { f.vent = +D.fergeVent || 0; f.ukjent = true; }
      extra += f.vent; ferger.push(f);
    }
    return { ...L, ferger, pauses, fw: extra, total: L.min + pauses * PAUSE_MIN + extra, kind: ferger.length ? "ferge" : "vei", driveMin: L.min };
  };
  const evalCrossing = async (c, pt) => {
    const L1 = await leg(prev, c.p1, { noFerry: true });
    if (!L1) return null;
    const p1 = D.pause ? Math.floor(L1.min / PAUSE_ETTER) : 0;
    const atQuay = t + L1.min + p1 * PAUSE_MIN;
    const dep = await enturTrip(c.q1, c.q2, day.dato, atQuay + FERRY_CHECKIN);
    if (!dep || dep.start > atQuay + 6 * 60) return null;
    const L2 = await leg(c.p2, pt, { noFerry: true });
    if (!L2) return null;
    const p2 = D.pause ? Math.floor(L2.min / PAUSE_ETTER) : 0;
    const cross = dep.end - dep.start, ckm = hav(c.p1, c.p2);
    const f = { navn: c.line, linje: dep.linje || c.line, min: Math.round(cross), km: Math.round(ckm), off: L1.min, fra: c.p1, til: c.p2, avgang: dep.start, vent: Math.max(0, dep.start - atQuay), fraKai: { id: c.q1.id, name: c.q1.n }, tilKai: { id: c.q2.id, name: c.q2.n }, via: true };
    return { min: L1.min + cross + L2.min, km: L1.km + ckm + L2.km, geom: [...L1.geom, ...L2.geom], est: L1.est || L2.est, ferger: [f], pauses: p1 + p2, fw: f.vent,
      total: (dep.end - t) + L2.min + p2 * PAUSE_MIN, kind: "ferge", driveMin: L1.min + L2.min };
  };
  const legTo = async (pt, st) => {
    if (!prev || !pt) return null;
    const mode = (st && st.ferge) || D.ferge || "auto";
    const alts = [];
    const A = await leg(prev, pt);
    alts.push(await evalOsrm(A));
    let roadKm = A.km;
    if (mode !== "auto" || (A.ferger && A.ferger.length) || A.km > 15) {
      const R = (A.ferger && A.ferger.length) ? await leg(prev, pt, { noFerry: true }) : null;
      if (R) { alts.push(await evalOsrm(R)); roadKm = R.km }
    }
    if (mode !== "vei") for (const c of ferryCandidates(prev, pt, roadKm)) { const x = await evalCrossing(c, pt).catch(() => null); if (x) alts.push(x) }
    const real = alts.filter(a => !a.est), pool = real.length ? real : alts;
    const best = k => pool.filter(a => !k || a.kind === k).sort((a, b) => a.total - b.total)[0];
    const bv = best("vei"), bf = best("ferge");
    let L = mode === "vei" ? (bv || best()) : mode === "ferge" ? (bf || best()) : best();
    if (mode === "vei" && !bv) out.warn.push(`Fant ingen rute uten ferje til ${st && st.k ? ((kunde(st.k) || {}).n || st.k) : "neste stopp"} – bruker ferja.`);
    if (mode === "ferge" && !bf) out.warn.push(`Fant ingen fergeforbindelse til ${st && st.k ? ((kunde(st.k) || {}).n || st.k) : "neste stopp"} – kjører rundt.`);
    L = { ...L, alt: { vei: bv ? bv.total : null, ferge: bf ? bf.total : null, mode } };
    if (L.ferger.length) out.ferger.push(...L.ferger);
    out.driveMin += L.driveMin; out.km += L.km; if (L.est) out.est = true;
    return L;
  };
  // Lunsj: automatisk mellom to stopp i tidsrommet 11–12.30, eller fast klokkeslett hvis satt. Kan slås av per dag.
  const lun = day.lunsj || {};
  const lMin = +lun.min || +D.lunsjMin || LUNSJ_MIN, lKl = toMin(lun.kl);
  const W0 = lKl != null ? lKl : LUNSJ_FRA, W1 = lKl != null ? lKl : LUNSJ_TIL;
  let lunchDone = !!lun.av;
  const lunch = (begin, underveis) => { out.items.push({ kind: "lunsj", n: "L", begin, end: begin + lMin, underveis, fast: lKl != null }); lunchDone = true };
  // Godtatte invitasjoner fra kolleger denne dagen legges inn automatisk (låst tid og sted) – gjelder bare min egen rute
  const stops = day.stopp.slice();
  if (window.KKInv && isOwnPlan()) {
    const inv = window.KKInv.accepted().filter(i => i.dato === day.dato && i.rute_id !== plan.id && i.fra_kl != null && !stops.some(x => x.inv === i.id));
    inv.sort((a, b) => a.fra_kl - b.fra_kl).forEach(i => {
      const v = { type: "avtale", kat: "invitasjon", inv: i.id, ruteId: i.rute_id, stoppUid: i.stopp_uid, uid: "inv-" + i.id, tittel: `Kundemøte hos ${i.kundenavn}`, med: i.fra_epost, min: Math.max(15, (i.til_kl || i.fra_kl + 60) - i.fra_kl), avtalt: hm(i.fra_kl), lat: i.lat, lon: i.lon, sted: i.kundenavn, adr: i.sted, virtuell: true };
      const prevC = computed[di];
      let at = stops.length;
      if (hint[i.id] != null) at = Math.min(hint[i.id], stops.length); else
      for (let k = 0; k < stops.length; k++) {
        const s = stops[k], kl = toMin(s.avtalt);
        const pc = prevC && prevC.items.find(x => x.st === s);
        const b = kl != null ? kl : pc ? pc.begin : null;
        if (b != null && b > i.fra_kl) { at = k; break }
      }
      stops.splice(at, 0, v);
    });
  }
  // Avtalt med kunden uten eget klokkeslett: lås tiden som ble avtalt (fra sist lagrede plan), så rutevalg ikke flytter møtet
  const lagret = (D.sammendrag && D.sammendrag[di] && D.sammendrag[di].stopp) || [];
  stops.forEach(st => {
    if (st.virtuell || isAvt(st) || st.status !== "avtalt" || toMin(st.avtalt) != null) return;
    const e = lagret.find(x => x.type === "kunde" && x.k === st.k && x.fra != null);
    if (e) st.avtalt = hm(e.fra);
  });
  stops.forEach((st, pos) => { st._pos = pos; st._si = st.virtuell ? -1 : day.stopp.indexOf(st) });
  for (const st of stops) {
    const si = st._si, pos = st._pos; delete st._si; delete st._pos;
    const avt = isAvt(st);
    if (!avt && (st.status === "avlyst" || st.status === "utsatt")) {
      out.items.push({ kind: "kunde", si, n: "–", st, c: kunde(st.k), pt: null, leg: null, arr: t, begin: t, end: t, wait: 0, late: 0, skip: true });
      continue;
    }
    const c = avt ? null : kunde(st.k);
    const pt = stopPt(st);
    // A: lunsj før vi kjører videre (vi er ferdig med forrige stopp innenfor vinduet)
    if (!lunchDone && pos > 0 && t >= W0 - 15 && t <= W1) { const b = ceil15(Math.max(t, W0)); lunch(b, false); t = b + lMin }
    const L = await legTo(pt, st);
    let base = L ? t + L.total : t;
    // B: lunsj underveis når kjøringen går gjennom lunsjvinduet
    if (!lunchDone && pos > 0 && L && t < W0 - 15 && base > W0) { lunch(W0, true); base += lMin }
    const arr = L ? ceil15(base) : base;
    const want = toMin(st.avtalt);
    const begin = want != null && want > arr ? want : arr;
    const late = want != null && arr > want + 1 ? arr - want : 0;
    const len = +st.min || (avt ? (AVT[st.kat] || {}).min : D.besokMin) || 60;
    let num;
    if (avt) num = (AVT[st.kat] || {}).sym || "A"; else { n++; num = `${di + 1}.${n}`; out.visits++ }
    if (!avt && !st.virtuell && st.status === "avtalt" && want == null) st.avtalt = hm(begin);  // første beregning etter at besøket ble avtalt
    out.items.push({ kind: avt ? "avtale" : "kunde", si, n: num, st, c, pt, leg: L, arr, begin, end: begin + len, wait: begin - arr, late });
    t = begin + len; if (pt) prev = pt;
  }
  // Et godtatt møte som ikke rekkes: flytt det tidligere i dagen og regn på nytt
  const lateInv = out.items.find(x => x.st && x.st.virtuell && x.late > 0 && stops.indexOf(x.st) > 0);
  if (lateInv) { const h = { ...hint, [lateInv.st.inv]: stops.indexOf(lateInv.st) - 1 }; return computeDay(day, di, h) }
  if (!lunchDone && !lun.av && stops.length > 1) out.warn.push(lKl != null ? `Fant ikke plass til lunsj kl. ${lun.kl}.` : "Fant ikke plass til lunsj mellom 11.00 og 12.30.");
  if (day.slutt) {
    const pt = day.slutt.lat != null ? [day.slutt.lat, day.slutt.lon] : null;
    const L = await legTo(pt, day.slutt);
    t = L ? ceil15(t + L.total) : t;
    const it = { kind: "slutt", n: SYM[day.slutt.type] || "H", pt, leg: L, arr: t };
    if (day.slutt.type === "fly") {
      const dep = toMin(day.slutt.avgang), buf = FLY_RETUR[day.slutt.transport || "leiebil"] || 45;
      if (dep != null) { it.senest = dep - buf; it.margin = it.senest - t; if (it.margin < 0) out.warn.push(`Rekker ikke flyet kl. ${day.slutt.avgang} fra ${day.slutt.navn}: ${dur(-it.margin)} for sent (må være på flyplassen senest ${hm(it.senest)}).`) }
    }
    out.items.push(it);
  }
  out.end = t;
  if (out.end > 22 * 60) out.warn.push("Dagen slutter etter kl. 22.");
  vegPaaDag(out, day);
  return out;
}
/* Vegmeldinger (Statens vegvesen) på hver etappe, i tidsrommet man kjører den */
const VEG_VARSEL = ["stengt", "kolonne", "periodevis", "ras", "ulykke"];
function vegPaaDag(out, day) {
  const V = window.KKVeg; if (!V || !V.data || !day.dato) return;
  let t = out.items[0] ? out.items[0].t : 0;
  const sett = new Set();
  out.items.forEach(x => {
    if (x.kind === "start") return;
    if (x.kind === "lunsj") { t = x.end; return }
    if (x.leg && x.leg.geom && x.leg.geom.length > 1 && !x.skip) {
      x.veg = V.paaRute(x.leg.geom, day.dato, t, x.arr);
      x.veg.filter(m => VEG_VARSEL.includes(m.kat) && !sett.has(m.id)).forEach(m => {
        sett.add(m.id);
        out.warn.push(`${V.kort(m)} – på etappen til ${x.kind === "slutt" ? (day.slutt.type === "hjem" ? "hjem" : day.slutt.navn || "slutt") : x.n}.`);
      });
    }
    t = x.end != null ? x.end : x.arr != null ? x.arr : t;
  });
}
function vegHtml(veg) {
  const V = window.KKVeg; if (!V || !veg || !veg.length) return "";
  return veg.map(m => `<details class="vegwarn${VEG_VARSEL.includes(m.kat) ? " alvor" : ""}" style="--vk:${(V.KAT[m.kat] || V.KAT.annet).f}"><summary>${esc(V.kort(m))}</summary>${V.html(m, true)}</details>`).join("");
}

/* ---------- lagring ---------- */
function setStatus(t) { const e = $("plStatus"); if (e) e.textContent = t }
function scheduleSave() {
  if (readonly) return;
  setStatus("Endringer ikke lagret …");
  clearTimeout(saveT); saveT = setTimeout(save, 900);
}
function summary() {
  return plan.data.dager.map((d, i) => {
    const c = computed[i]; if (!c) return null;
    const st = c.items[0], P = x => x && x.pt ? [+x.pt[0].toFixed(5), +x.pt[1].toFixed(5)] : null;
    return {
      startPt: P(st), start: st.t, slutt: Math.round(c.end), km: Math.round(c.km), kjoring: Math.round(c.driveMin), besok: c.visits,
      fra: d.start.type === "fly" ? `Fly ${d.start.flyplass || ""}`.trim() : d.start.type === "hotell" ? (d.start.navn || "Hotell") : "Hjemme",
      stopp: c.items.filter(x => x.kind !== "start").map(x => x.kind === "kunde"
        ? { n: x.n, type: "kunde", k: x.st.k, status: x.st.status || "planlagt", skip: !!x.skip, deltakere: (x.st.deltakere || []).map(kollNavn), kontakt: x.st.kontakt || "", navn: x.c ? x.c.n : x.st.k, sted: x.c ? [x.c.adr, x.c.ps].filter(Boolean).join(", ") : "", fra: Math.round(x.begin), til: Math.round(x.end), ankomst: Math.round(x.arr), kjoring: x.leg ? Math.round(x.leg.total) : 0, vent: Math.round(x.wait || 0), pt: P(x) }
        : x.kind === "avtale"
        ? { n: x.n, type: "avtale", kat: x.st.kat, navn: avtNavn(x.st) + (x.st.virtuell ? ` (med ${kollNavn(x.st.med)})` : ""), sted: (AVT[x.st.kat] || {}).avd ? "Lindab " + AVT[x.st.kat].avd : (x.st.adr || x.st.sted || ""), fra: Math.round(x.begin), til: Math.round(x.end), ankomst: Math.round(x.arr), kjoring: x.leg ? Math.round(x.leg.total) : 0, pt: P(x) }
        : x.kind === "lunsj"
        ? { n: x.n, type: "lunsj", navn: "Lunsj", fra: Math.round(x.begin), til: Math.round(x.end), ankomst: Math.round(x.begin), kjoring: 0, underveis: !!x.underveis }
        : { n: x.n, type: d.slutt.type, navn: d.slutt.type === "hjem" ? "Hjem" : d.slutt.type === "fly" ? `Fly fra ${d.slutt.navn}${d.slutt.avgang ? " kl. " + d.slutt.avgang : ""}` : d.slutt.navn, sted: d.slutt.adr || "", ankomst: Math.round(x.arr), kjoring: x.leg ? Math.round(x.leg.total) : 0, pt: P(x) })
    };
  });
}
let computing = Promise.resolve();
async function save() {
  if (readonly || !plan) return;
  await computing;
  const sb = KK().sb;
  plan.data.sammendrag = summary();
  const row = { tittel: plan.tittel || "Ny rute", data: plan.data, delt_med: plan.delt_med || [], endret: new Date().toISOString() };
  let res;
  if (plan.id) res = await sb.from("ruteplaner").update(row).eq("id", plan.id).select("id,laget_av").single();
  else res = await sb.from("ruteplaner").insert(row).select("id,laget_av").single();
  if (res.error) { setStatus("Kunne ikke lagre: " + res.error.message); return }
  plan.id = res.data.id; plan.laget_av = res.data.laget_av;
  store.set("kk_plan", plan.id);
  setStatus("Lagret " + new Date().toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" }));
  loadList(true);
  if (window.KKInv) { window.KKInv.flushPending(plan.id).catch(() => { }); window.KKInv.syncFromPlan(plan, plan.data.sammendrag).catch(() => { }) }
}
async function loadList(quiet) {
  const { data, error } = await KK().sb.from("ruteplaner").select("id,tittel,laget_av,endret,delt_med").order("endret", { ascending: false });
  if (!error) plans = data || [];
  if (!quiet) render(); else renderPicker();
}
async function openPlan(id, dayIdx) {
  const { data, error } = await KK().sb.from("ruteplaner").select("*").eq("id", id).single();
  if (error || !data) { setStatus("Fant ikke ruten."); return }
  plan = { id: data.id, tittel: data.tittel, laget_av: data.laget_av, delt_med: data.delt_med || [], data: Object.assign({ besokMin: 60, pause: true, fergeVent: 30, dager: [] }, data.data || {}) };
  if (!plan.data.dager.length) plan.data.dager.push(newPlan().data.dager[0]);
  ensureUids(plan);
  readonly = plan.laget_av !== (me().epost || "");
  active = Math.min(Math.max(0, dayIdx || 0), plan.data.dager.length - 1); hotelMode = false; overview = false; wantFit = true; store.set("kk_plan", id);
  return recompute();
}

/* ---------- endringer ---------- */
function day() { return plan.data.dager[active] }
function change() { scheduleSave(); recompute() }
function addStop(k) {
  if (overview) { overview = false; render() }
  const c = kunde(k);
  if (!c) return;
  if (c.lat == null) { flash(`${c.n} mangler sted og kan ikke legges i ruten.`); return }
  const d = day();
  if (d.stopp.some(s => s.k === k)) { flash(`${c.n} er allerede med på dag ${active + 1}.`); return }
  d.stopp.push({ uid: uid(), k, min: plan.data.besokMin || 60, avtalt: "" });
  change();
}
let flashMsg = null;
function flash(t) { flashMsg = { t, until: Date.now() + 3500 }; showFlash(); clearTimeout(flash.tm); flash.tm = setTimeout(() => { flashMsg = null; showFlash() }, 3600) }
function showFlash() { const e = $("plFlash"); if (!e) return; const on = flashMsg && Date.now() < flashMsg.until; e.hidden = !on; if (on) e.textContent = flashMsg.t }
function setEnd(slutt) {
  const d = day(); d.slutt = slutt; hotelMode = false; clearHotels();
  // neste dag starter fra hotellet
  const nx = plan.data.dager[active + 1];
  if (nx && slutt.type === "hotell" && nx.start.type === "hotell") Object.assign(nx.start, { navn: slutt.navn, lat: slutt.lat, lon: slutt.lon });
  change();
}
let avtMode = false, delPlanArm = false, shareOpen = false, KOLL = null, flyMode = false, flyOpen = store.get("kk_flyopen", false);
function noteField(st, ro) {
  if (!window.KKInv || !st.uid) return "";
  const deltar = (st.deltakere || []).includes(me().epost);
  return window.KKInv.noteHtml(plan.id, st.uid, { readonly: !!ro && !deltar });
}
async function loadKolleger() {
  if (KOLL) return KOLL;
  const { data } = await KK().sb.rpc("kolleger");
  KOLL = data || []; return KOLL;
}
const kollNavn = e => { const k = (KOLL || []).find(x => x.epost === e); return k ? k.navn : String(e || "").split("@")[0] };
const isOwner = () => plan && (!plan.id || plan.laget_av === me().epost);
const isOwnPlan = isOwner;
function shareHtml() {
  if (!shareOpen) return "";
  const list = (KOLL || []).filter(k => k.epost !== plan.laget_av);
  if (!KOLL) return `<div class="sharebox"><div class="status">Henter kolleger …</div></div>`;
  const own = isOwner();
  return `<div class="sharebox"><b>Del ruta med</b>${own ? "" : `<div class="mut">Bare ${esc(kollNavn(plan.laget_av))} kan endre hvem ruta er delt med.</div>`}
    ${list.map(k => `<label class="chk"><input type="checkbox" data-share="${esc(k.epost)}" ${(plan.delt_med || []).includes(k.epost) ? "checked" : ""} ${own ? "" : "disabled"}> ${esc(k.navn)}</label>`).join("") || `<div class="mut">Ingen andre brukere.</div>`}
    <div class="mut">De du deler med kan lese ruta og laste ned PDF, og den vises i kalenderen deres. Bare du kan endre den.</div></div>`;
}
function addDeltaker(st, epost) {
  if (!st.uid) st.uid = uid();
  st.deltakere = [...new Set([...(st.deltakere || []), epost])];
  flash(`${kollNavn(epost)} får en invitasjon til møtet og må godta den.`);
}
const INVS = { ventende: ["Venter på svar", ""], godtatt: ["✓ Godtatt", "avtalt"], avslatt: ["Avslått", "avlyst"] };
async function deletePlan() {
  if (!isOwner()) return;
  clearTimeout(saveT); saveT = null;
  const tittel = plan.tittel || "Ruta";
  if (plan.id) {
    const { error } = await KK().sb.from("ruteplaner").delete().eq("id", plan.id);
    if (error) { flash("Kunne ikke slette: " + error.message); return }
  }
  try { localStorage.removeItem("kk_plan") } catch (e) { }
  await loadList(true);
  const next = plans.find(p => p.laget_av === me().epost);
  if (next) await openPlan(next.id);
  else { plan = newPlan(); plan.laget_av = me().epost; readonly = false; active = 0; computed = []; recompute() }
  if (window.KKCal && window.KKCal.load) window.KKCal.load();
  flash(`«${tittel}» er slettet.`);
}
const STATUS = [["planlagt", "Planlagt"], ["avtalt", "Avtalt"], ["utsatt", "Utsatt"], ["avlyst", "Avlyst"]];
function acLabel(c) { return `${c.n} · ${c.ps || "uten sted"}${c.pro ? " (prospekt)" : ""} · ${c.k}` }
function acOptions() { return KK().DATA.filter(c => c.lat != null || !c.pro).map(c => `<option value="${esc(acLabel(c))}"></option>`).join("") }
// Setter et stopp inn på riktig plass ut fra klokkeslett (avtalt), ellers sist
function insertByTime(dd, di, st) {
  const kl = toMin(st.avtalt), c = computed[di];
  let at = dd.stopp.length;
  if (kl != null && c) { const hit = c.items.find(x => (x.kind === "kunde" || x.kind === "avtale") && x.si >= 0 && x.begin >= kl); if (hit) at = hit.si }
  dd.stopp.splice(Math.min(at, dd.stopp.length), 0, st);
}
function addDay() {
  const prev = plan.data.dager[plan.data.dager.length - 1];
  const home = homeOf();
  const s = prev.slutt && prev.slutt.type === "hotell"
    ? { type: "hotell", navn: prev.slutt.navn, lat: prev.slutt.lat, lon: prev.slutt.lon, kl: "08:00" }
    : { type: "hjem", navn: home.adresse, lat: home.lat, lon: home.lon, kl: "07:00" };
  plan.data.dager.push(newDay(addDays(prev.dato, 1), s));
  active = plan.data.dager.length - 1; change();
}

/* ---------- flyreise: søk i flyavganger og korrespondanser (Entur, rutedata fra Avinor) ---------- */
const flyRes = new Map();   // etappe-id -> { laster, feil, liste }
const flyplass = kode => FLYPLASSER.find(f => f[0] === kode);
const hmD = d => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const isoD = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
async function flyStopp(kode) {
  const f = flyplass(kode); if (!f) throw new Error("ukjent flyplass " + kode);
  const key = "air" + kode;
  if (!EC.has(key)) EC.set(key, entur(`query($lat:Float!,$lon:Float!){ nearest(latitude:$lat, longitude:$lon, maximumDistance:6000, filterByModes:[air], filterByPlaceTypes:[stopPlace], first:1){ edges{ node{ place{ ... on StopPlace { id name } } } } } }`, { lat: f[2], lon: f[3] })
    .then(d => { const e = d.nearest && d.nearest.edges[0]; if (!e) throw new Error(`fant ikke ${f[1]} i Entur`); return e.node.place })
    .catch(e => { EC.delete(key); throw e }));
  return EC.get(key);
}
// Alle flyforbindelser fra A til B på en dato fra et klokkeslett og ut dagen, direkte og med bytte
async function flySok(leg) {
  const [a, b] = await Promise.all([flyStopp(leg.fra), flyStopp(leg.til)]);
  const start = new Date(`${leg.dato}T${leg.etter || "05:00"}:00`), slutt = new Date(`${leg.dato}T23:59:00`);
  const vindu = Math.max(60, Math.round((slutt - start) / 60000));
  const d = await entur(`query($f:String!,$t:String!,$d:DateTime!,$w:Int!){ trip(from:{place:$f}, to:{place:$t}, dateTime:$d, searchWindow:$w, numTripPatterns:25, modes:{accessMode:foot, egressMode:foot, transportModes:[{transportMode:air}]}){ tripPatterns{ duration legs{ mode aimedStartTime aimedEndTime expectedStartTime expectedEndTime fromPlace{ name } toPlace{ name } serviceJourney{ publicCode } line{ publicCode name authority{ name } operator{ name } } } } } }`,
    { f: a.id, t: b.id, d: start.toISOString(), w: vindu });
  const sett = new Set(), ut = [];
  for (const p of (d.trip && d.trip.tripPatterns) || []) {
    const fly = p.legs.filter(l => l.mode !== "foot");
    if (!fly.length || fly.some(l => l.mode !== "air")) continue;
    const id = fly.map(l => ((l.serviceJourney && l.serviceJourney.publicCode) || (l.line && l.line.name)) + l.aimedStartTime).join("|"); if (sett.has(id)) continue; sett.add(id);
    const dep = new Date(fly[0].aimedStartTime), arr = new Date(fly[fly.length - 1].aimedEndTime);
    if (dep < start || isoD(dep) !== leg.dato) continue;
    ut.push({
      dep, arr, min: Math.round((arr - dep) / 60000),
      legs: fly.map(l => ({ nr: (l.serviceJourney && l.serviceJourney.publicCode) || (l.line && (l.line.publicCode || l.line.name)) || "", sel: (l.line && ((l.line.operator && l.line.operator.name) || (l.line.authority && l.line.authority.name))) || "",
        fra: l.fromPlace.name, til: l.toPlace.name, dep: new Date(l.aimedStartTime), arr: new Date(l.aimedEndTime) })),
      bytter: fly.slice(1).map((l, i) => ({ sted: fly[i].toPlace.name.replace(/ lufthavn.*$/i, ""), vent: Math.round((new Date(l.aimedStartTime) - new Date(fly[i].aimedEndTime)) / 60000) }))
    });
  }
  // Skjul forbindelser med flere bytter enn nødvendig (f.eks. via Trondheim og Oslo når det går via Tromsø)
  const minBytter = Math.min(...ut.map(x => x.bytter.length), 9);
  const valgt = ut.filter(x => x.bytter.length <= Math.max(1, minBytter));
  valgt.sort((x, y) => x.dep - y.dep || x.min - y.min);
  return valgt;
}
const flyTekst = r => `${r.legs.map(l => l.nr).filter(Boolean).join(" + ")} ${hmD(r.dep)}–${hmD(r.arr)}${r.bytter.length ? ` via ${r.bytter.map(b => b.sted).join(", ")}` : ""}`.trim();
function flyLegs() { const D = plan.data; if (!Array.isArray(D.fly)) D.fly = []; return D.fly }
function nyEtappe(fra, til, dato) { return { id: Math.random().toString(36).slice(2, 9), fra, til, dato, etter: "05:00" } }
function dagForDato(dt, startFor) {
  const D = plan.data; let i = D.dager.findIndex(x => x.dato === dt);
  if (i < 0) {
    const home = homeOf();
    D.dager.push(newDay(dt, startFor || { type: "hjem", navn: home.adresse, lat: home.lat, lon: home.lon, kl: "07:00" }));
    D.dager.sort((x, y) => x.dato.localeCompare(y.dato)); i = D.dager.findIndex(x => x.dato === dt);
  }
  return i;
}
function velgFly(leg, r) {
  leg.valgt = { txt: flyTekst(r), dep: hmD(r.dep), arr: hmD(r.arr), depDato: isoD(r.dep), arrDato: isoD(r.arr) };
  scheduleSave(); render();
}
// Opphold i byen mellom to fly: etappe i lander, etappe i+1 drar videre
function opphold(L, i) {
  const A = L[i], B = L[i + 1]; if (!B) return null;
  const fra = (A.valgt && A.valgt.arrDato) || A.dato, til = (B.valgt && B.valgt.depDato) || B.dato;
  const netter = Math.max(0, Math.round((new Date(til + "T12:00") - new Date(fra + "T12:00")) / 864e5));
  return { by: A.til, fra, til, netter };
}
const hotellNavn = n => String(n || "").replace(/\s+/g, " ").trim();
function hotellerNaer(kode) {
  const f = flyplass(kode); if (!f || !hotelAll) return [];
  return hotelAll.filter(h => h.typ === "hotel" || h.typ === "guest_house" || h.typ === "apartment")
    .map(h => ({ ...h, km: hav([f[2], f[3]], [h.lat, h.lon]) })).filter(h => h.km < 25)
    .sort((x, y) => (x.typ === "hotel" ? 0 : 1) - (y.typ === "hotel" ? 0 : 1) || x.km - y.km).slice(0, 25);
}
// Lager dagene for reisen ut fra valgte fly, transport og hotell. Kunder legges inn etterpå.
function byggDager() {
  const L = flyLegs();
  const mangler = L.findIndex(x => !x.valgt);
  if (mangler >= 0) { flash(`Velg fly for etappe ${mangler + 1} først.`); return }
  const P = prof(), D = plan.data; let forste = null, ant = 0;
  // fjern tom standarddag som ikke er en del av reisen
  const brukt = new Set();
  for (let i = 0; i < L.length - 1; i++) {
    const A = L[i], B = L[i + 1], o = opphold(L, i), f = flyplass(o.by), tr = A.transport || P.flyTransport || "leiebil", H = A.hotell;
    for (let k = 0; k <= o.netter; k++) {
      const dt = addDays(o.fra, k);
      // Samme dag som forrige by forlates: lander du etter kl. 12, hører dagen til byen du reiser fra,
      // og oppholdet her starter fra hotellet neste morgen. Lander du før kl. 12, får byen du kommer til dagen.
      if (k === 0 && brukt.has(dt) && toMin(A.valgt.arr) >= 720) continue;
      const idx = dagForDato(dt), d = D.dager[idx]; brukt.add(dt);
      if (k === 0) d.start = { type: "fly", flyplass: f[0], navn: f[1], lat: f[2], lon: f[3], kl: A.valgt.arr, transport: tr, flyInfo: A.valgt.txt };
      else d.start = H ? { type: "hotell", navn: H.navn, lat: H.lat, lon: H.lon, kl: P.hotellKl || "08:00" } : { type: "hotell", navn: "", lat: null, lon: null, kl: "08:00" };
      if (k === o.netter) d.slutt = { type: "fly", navn: f[1], kode: f[0], lat: f[2], lon: f[3], avgang: B.valgt.dep, transport: tr, flyInfo: B.valgt.txt };
      else d.slutt = H ? { type: "hotell", navn: H.navn, lat: H.lat, lon: H.lon, adr: H.adr || "" } : null;
      if (!forste) forste = dt;
    }
  }
  ant = brukt.size;
  if (!ant) { flash("Reisen trenger minst to etapper (ut og hjem) for å lage dager."); return }
  // en tom dag fra en ny rute som ikke hører til reisen, fjernes
  D.dager = D.dager.filter(d => brukt.has(d.dato) || d.stopp.length || d.start.type !== "hjem");
  D.dager.sort((x, y) => x.dato.localeCompare(y.dato));
  overview = false; active = Math.max(0, D.dager.findIndex(d => d.dato === forste));
  flyOpen = false; store.set("kk_flyopen", false);   // lukk flypanelet så dagene og møtene vises; «✈ Flyreise» åpner det igjen
  flash(`${ant} ${ant === 1 ? "dag er" : "dager er"} satt opp med fly, transport og hotell. Legg til kundene dag for dag.`);
  change();
}
async function sokEtappe(leg) {
  leg.vis = true; flyRes.set(leg.id, { laster: true }); render();
  try { flyRes.set(leg.id, { liste: await flySok(leg) }) }
  catch (e) { flyRes.set(leg.id, { feil: e.message || String(e) }) }
  render();
}
function oppholdHtml(L, i, ro) {
  const o = opphold(L, i); if (!o) return "";
  const A = L[i], f = flyplass(o.by), by = f ? f[1].replace(/ lufthavn.*$/i, "") : o.by, tr = A.transport || prof().flyTransport || "leiebil";
  if (o.netter > 0 && !hotelAll) loadHotelsNN().then(() => { if (open && flyOpen) render() }).catch(() => { });
  const H = hotellerNaer(o.by), valgt = A.hotell ? A.hotell.navn : "";
  return `<div class="flyopph">
    <div><b>Opphold i ${esc(by)}</b> <span class="mut">${o.netter ? `${esc(dato(o.fra))}–${esc(dato(o.til))} · ${o.netter} ${o.netter === 1 ? "natt" : "netter"}` : `${esc(dato(o.fra))} · samme dag videre`}</span></div>
    <div class="plrow small wrap">
      <label>Rundt i byen <select data-flyopp="${A.id}:transport" ${ro}><option value="leiebil" ${tr === "leiebil" ? "selected" : ""}>Leiebil</option><option value="taxi" ${tr === "taxi" ? "selected" : ""}>Drosje</option></select></label>
      ${o.netter ? `<label>Hotell <select data-flyopp="${A.id}:hotell" ${ro}><option value="">${hotelAll ? "Velg hotell …" : "Laster hoteller …"}</option>${valgt && !H.some(h => hotellNavn(h.navn) === hotellNavn(valgt)) ? `<option value="__valgt" selected>${esc(valgt)}</option>` : ""}${H.map((h, j) => `<option value="${j}" ${hotellNavn(h.navn) === hotellNavn(valgt) ? "selected" : ""}>${esc(h.navn)} · ${h.km.toFixed(1).replace(".", ",")} km</option>`).join("")}</select></label>` : ""}
    </div></div>`;
}
function flyPanelHtml(ro) {
  if (!flyOpen) return "";
  const L = flyLegs(), opt = v => FLYPLASSER.map(f => `<option value="${f[0]}" ${v === f[0] ? "selected" : ""}>${esc(f[1].replace(/ lufthavn.*$/i, ""))} (${f[0]})</option>`).join("");
  const resHtml = leg => {
    const R = flyRes.get(leg.id); if (!R || (leg.valgt && !leg.vis)) return leg.valgt ? `<div class="flyvalgt">✓ ${esc(leg.valgt.txt)} <button type="button" class="linkbtn" data-flyvis="${leg.id}">Bytt fly</button></div>` : "";
    if (R.laster) return `<div class="status">Søker etter fly …</div>`;
    if (R.feil) return `<div class="status">Fikk ikke søkt: ${esc(R.feil)}</div>`;
    if (!R.liste.length) return `<div class="status">Fant ingen flyforbindelser ${esc(dato(leg.dato))} etter kl. ${esc(leg.etter || "05:00")}. Prøv en annen dato.</div>`;
    return `<ul class="flylist">${R.liste.map((r, j) => `<li class="${leg.valgt && leg.valgt.txt === flyTekst(r) ? "valgt" : ""}">
        <div class="flytid"><b>${hmD(r.dep)} → ${hmD(r.arr)}</b><span>${dur(r.min)}${r.bytter.length ? ` · ${r.bytter.length} bytte` : " · direkte"}</span></div>
        <div class="flyinfo">${r.legs.map(l => `<span class="flynr">${esc(l.nr)}</span> ${esc(l.fra.replace(/ lufthavn.*$/i, ""))} ${hmD(l.dep)} → ${esc(l.til.replace(/ lufthavn.*$/i, ""))} ${hmD(l.arr)}${l.sel ? ` <span class="mut">${esc(l.sel)}</span>` : ""}`).join("<br>")}
          ${r.bytter.map(b => `<div class="${b.vent < 35 ? "late" : "mut"}">Bytte i ${esc(b.sted)}: ${dur(b.vent)}${b.vent < 35 ? " – kort tid" : ""}</div>`).join("")}</div>
        ${ro ? "" : `<div class="flyknapp"><button type="button" class="btn sm ${leg.valgt && leg.valgt.txt === flyTekst(r) ? "pri" : ""}" data-flyvelg="${leg.id}:${j}">${leg.valgt && leg.valgt.txt === flyTekst(r) ? "✓ Valgt" : "Velg dette flyet"}</button></div>`}
      </li>`).join("")}</ul>`;
  };
  return `<div class="flypanel">
    <div class="mut">1) Legg inn reisen og velg fly på hver etappe. 2) Velg leiebil eller drosje og hotell for hvert opphold. 3) «Bygg dagene» setter opp dagene i ruta – deretter legger du til kundene. Pris og ledige plasser sjekker du hos flyselskapet.</div>
    ${ro ? "" : `<div class="plrow small wrap"><label>Hele reisen <input id="flyKjede" placeholder="F.eks. TOS BOO ALF TOS" autocomplete="off"></label><button type="button" class="btn sm" id="flyKjedeBtn">Lag etapper</button></div>`}
    ${L.map((leg, i) => `<div class="flyleg">
      <div class="plrow small wrap"><b>Etappe ${i + 1}</b>
        <select data-flyf="${leg.id}:fra" ${ro} aria-label="Fra">${opt(leg.fra)}</select> →
        <select data-flyf="${leg.id}:til" ${ro} aria-label="Til">${opt(leg.til)}</select>
        <input type="date" data-flyf="${leg.id}:dato" value="${esc(leg.dato)}" ${ro} aria-label="Dato">
        <label>etter <input type="time" data-flyf="${leg.id}:etter" value="${esc(leg.etter || "05:00")}" ${ro}></label>
        <button type="button" class="btn sm pri" data-flysok="${leg.id}">Søk</button>
        ${ro ? "" : `<button type="button" class="btn sm" data-flydel="${leg.id}" aria-label="Fjern etappen">×</button>`}</div>
      ${resHtml(leg)}</div>${oppholdHtml(L, i, ro)}`).join("")}
    ${ro ? "" : `<div class="plrow small wrap"><button type="button" class="btn sm" id="flyAdd">+ Etappe</button>${L.length > 1 ? `<button type="button" class="btn pri" id="flyBygg" ${L.some(x => !x.valgt) ? `title="Velg fly på alle etappene først"` : ""}>Bygg dagene</button>` : ""}</div>`}
    <div class="dsrc mut">Rutetider: Entur (Avinor). Viser planlagte tider; sjekk forsinkelser og innsjekk på reisedagen.</div>
  </div>`;
}
function bindFly() {
  if ($("plFlyTog")) $("plFlyTog").onclick = () => { flyOpen = !flyOpen; store.set("kk_flyopen", flyOpen); render() };
  if (!flyOpen) return;
  const L = flyLegs(), finn = id => L.find(x => x.id === id);
  document.querySelectorAll("#planner [data-flysok]").forEach(b => b.onclick = () => { const leg = finn(b.dataset.flysok); if (leg) sokEtappe(leg) });
  if (readonly) return;
  document.querySelectorAll("#planner [data-flyf]").forEach(el => el.onchange = () => {
    const [id, f] = el.dataset.flyf.split(":"), leg = finn(id); if (!leg) return;
    leg[f] = el.value; delete leg.valgt; flyRes.delete(id); scheduleSave(); render();
  });
  document.querySelectorAll("#planner [data-flydel]").forEach(b => b.onclick = () => { const i = L.findIndex(x => x.id === b.dataset.flydel); if (i >= 0) { flyRes.delete(L[i].id); L.splice(i, 1); scheduleSave(); render() } });
  const hent = v => { const [id, j] = v.split(":"), leg = finn(id), R = flyRes.get(id); return leg && R && R.liste ? [leg, R.liste[+j]] : [] };
  document.querySelectorAll("#planner [data-flyvelg]").forEach(b => b.onclick = () => { const [leg, r] = hent(b.dataset.flyvelg); if (r) { leg.vis = false; velgFly(leg, r) } });
  document.querySelectorAll("#planner [data-flyvis]").forEach(b => b.onclick = () => { const leg = finn(b.dataset.flyvis); if (!leg) return; leg.vis = true; if (flyRes.has(leg.id)) render(); else sokEtappe(leg) });
  document.querySelectorAll("#planner [data-flyopp]").forEach(el => el.onchange = () => {
    const [id, f] = el.dataset.flyopp.split(":"), i = L.findIndex(x => x.id === id), leg = L[i]; if (!leg) return;
    if (f === "transport") leg.transport = el.value;
    if (f === "hotell") { if (el.value === "") delete leg.hotell; else if (el.value !== "__valgt") { const h = hotellerNaer(leg.til)[+el.value]; if (h) leg.hotell = { navn: h.navn, lat: h.lat, lon: h.lon, adr: h.adr || "" } } }
    scheduleSave(); render();
  });
  if ($("flyBygg")) $("flyBygg").onclick = byggDager;
  if ($("flyAdd")) $("flyAdd").onclick = () => {
    const last = L[L.length - 1], f0 = plan.data.dager[0];
    L.push(last ? nyEtappe(last.til, last.fra, addDays(last.dato, 1)) : nyEtappe("TOS", "BOO", (f0 && f0.dato) || addDays(isoD(new Date()), 1)));
    scheduleSave(); render();
  };
  if ($("flyKjedeBtn")) $("flyKjedeBtn").onclick = () => {
    const ord = ($("flyKjede").value || "").split(/[\s,>→–-]+/).map(x => x.trim()).filter(Boolean);
    const koder = ord.map(o => { const u = o.toUpperCase(), l = o.toLowerCase(); const f = FLYPLASSER.find(x => x[0] === u) || FLYPLASSER.find(x => x[1].toLowerCase().startsWith(l)); return f && f[0] });
    if (koder.length < 2 || koder.some(k => !k)) { flash("Skriv flyplassene i rekkefølge, f.eks. «TOS BOO ALF TOS» eller «Tromsø Bodø Alta Tromsø»."); return }
    const f0 = plan.data.dager[0]; let dt = (f0 && f0.dato) || addDays(isoD(new Date()), 1);
    L.splice(0, L.length); flyRes.clear();
    for (let i = 0; i < koder.length - 1; i++) { L.push(nyEtappe(koder[i], koder[i + 1], dt)); dt = addDays(dt, 1) }
    scheduleSave(); render();
    L.forEach(leg => sokEtappe(leg));
  };
}

/* ---------- hotell ---------- */
function clearHotels() { if (hotelLayer) hotelLayer.clearLayers() }
let hotelState = { loading: false, list: [], err: "", from: null };
const HOTEL_KEY = "kk_hotels_nn_v1", HOTEL_TTL = 30 * 864e5;
let hotelAll = null, hotelLoading = null, hotelQ = "";
function loadHotelsNN() {
  if (hotelAll) return Promise.resolve(hotelAll);
  const c = loadHotelsNN.live || store.get("kk_hotels_live", false) ? store.get(HOTEL_KEY, null) : null;
  if (c && Date.now() - c.ts < HOTEL_TTL && c.list && c.list.length) { hotelAll = c.list; return Promise.resolve(hotelAll) }
  if (hotelLoading) return hotelLoading;
  if (!loadHotelsNN.live) {
    // Fast hotellregister for Nord-Norge som følger med appen (OpenStreetMap) – lastes umiddelbart
    const TY = { h: "hotel", m: "motel", g: "guest_house", v: "hostel", a: "apartment" };
    hotelLoading = fetch("data/hotell.json?v=20261115").then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json() })
      .then(a => { hotelAll = a.map(x => ({ navn: x[0], brand: x[1], lat: x[2], lon: x[3], typ: TY[x[4]] || "hotel", adr: x[5] })); return hotelAll })
      .finally(() => { hotelLoading = null });
    return hotelLoading;
  }
  const q = `[out:json][timeout:60];nwr["tourism"~"^(hotel|motel|guest_house|hostel|apartment)$"](64.9,10.5,71.4,31.5);out center tags;`;
  hotelLoading = fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } })
    .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json() })
    .then(j => {
      const list = (j.elements || []).map(e => { const t = e.tags || {}; return { navn: t.name || t.brand || "", brand: t.brand || "", lat: e.lat ?? (e.center && e.center.lat), lon: e.lon ?? (e.center && e.center.lon), typ: t.tourism,
        adr: [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ") + (t["addr:city"] ? ", " + t["addr:city"] : t["addr:postcode"] ? ", " + t["addr:postcode"] : "") } })
        .filter(h => h.lat != null && h.navn);
      hotelAll = list; store.set(HOTEL_KEY, { ts: Date.now(), list }); store.set("kk_hotels_live", true); return list;
    })
    .finally(() => { hotelLoading = null });
  return hotelLoading;
}
const hnorm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/å/g, "a");
function filterHotels() {
  const all = hotelAll || [], from = hotelState.from, q = hnorm(hotelQ).trim();
  let list;
  if (q) {
    const words = q.split(/\s+/);
    list = all.filter(h => { const t = hnorm(h.navn + " " + h.brand + " " + h.adr); return words.every(w => t.includes(w)) });
    // Stedsnavn: ta også med overnatting innen 15 km fra stedet
    const PS = (KK().GEO && KK().GEO.poststeder) || {};
    const place = q.length >= 3 && Object.entries(PS).find(([n]) => hnorm(n) === q) || (q.length >= 4 && Object.entries(PS).find(([n]) => hnorm(n).startsWith(q)));
    if (place) { const p = place[1], have = new Set(list); all.forEach(h => { if (!have.has(h) && hav([p[0], p[1]], [h.lat, h.lon]) < 15) list.push(h) }); if (!from) list.sort((a, b) => hav([p[0], p[1]], [a.lat, a.lon]) - hav([p[0], p[1]], [b.lat, b.lon])) }
  }
  else if (from) list = all.filter(h => hav(from, [h.lat, h.lon]) < 25);
  else list = all.slice();
  if (from) list.sort((a, b) => hav(from, [a.lat, a.lon]) - hav(from, [b.lat, b.lon]));
  return list;
}
function refreshHotels() {
  const list = filterHotels();
  hotelState.list = list;
  const el = $("plHotels"); if (el) el.innerHTML = hotelsHtml();
  bindHotelRows();
  drawHotels(list.slice(0, 150));
  if (hotelQ && list.length) { const map = KK().map, pts = list.slice(0, 40).map(h => [h.lat, h.lon]); if (pts.length === 1) map.setView(pts[0], 13); else map.fitBounds(L.latLngBounds(pts).pad(.15), { maxZoom: 13 }) }
}
function bindHotelRows() { document.querySelectorAll("#planner .hrow").forEach(btn => btn.onclick = () => { const h = hotelState.list[+btn.dataset.h]; if (h) setEnd({ type: "hotell", navn: h.navn, lat: h.lat, lon: h.lon, adr: h.adr }) }) }
async function showHotels(recenter = true) {
  const map = KK().map, c = computed[active];
  const last = c && [...c.items].reverse().find(i => i.pt && i.kind !== "slutt");
  if (last && recenter) map.setView(last.pt, Math.max(map.getZoom(), 11));
  hotelMode = true; hotelQ = "";
  hotelState = { loading: !hotelAll, list: [], err: "", from: last ? last.pt : null }; render();
  setTimeout(() => { const i = $("hQ"); if (i) i.focus() }, 30);
  try { await loadHotelsNN(); hotelState.loading = false; hotelState.err = "" }
  catch (e) { hotelState.loading = false; hotelState.err = e.message }
  if (hotelMode) refreshHotels();
}
function hotelsHtml() {
  const H = hotelState;
  if (H.loading) return `<div class="status">Henter hotellregisteret …</div>`;
  if (H.err) return `<div class="status">Fikk ikke hentet hoteller (${esc(H.err)}). Skriv adressen under.</div>`;
  if (!H.list.length) return `<div class="status">${hotelQ ? `Ingen treff på «${esc(hotelQ)}».` : "Ingen overnatting innen 25 km. Søk på navn eller sted."}</div>`;
  return `<div class="status">${H.list.length} treff${hotelQ ? "" : " innen 25 km"}${H.from ? ", nærmest først" : ""}. Klikk på H i kartet eller velg i lista.</div><div class="hlist">${H.list.slice(0, 60).map((h, i) => `<button type="button" class="hrow" data-h="${i}"><b>${esc(h.navn)}</b><span>${esc(h.adr || TYP[h.typ] || "")}${H.from ? ` · ${hav(H.from, [h.lat, h.lon]).toFixed(1)} km` : ""}</span></button>`).join("")}</div>`;
}
const TYP = { hotel: "Hotell", motel: "Motell", guest_house: "Gjestehus", hostel: "Vandrerhjem", apartment: "Leilighet" };
function drawHotels(list) {
  const map = KK().map;
  if (!hotelLayer) hotelLayer = L.layerGroup().addTo(map);
  hotelLayer.clearLayers();
  list.forEach(h => L.marker([h.lat, h.lon], { icon: L.divIcon({ className: "", html: `<div class="hicon" title="${esc(h.navn)}">H</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }), zIndexOffset: 900 })
    .bindTooltip(`${esc(h.navn)}${h.adr ? " · " + esc(h.adr) : ""}`, { direction: "top" })
    .on("click", () => setEnd({ type: "hotell", navn: h.navn, lat: h.lat, lon: h.lon, adr: h.adr })).addTo(hotelLayer));
}


/* ---------- kunder langs ruta ---------- */
let nearOpen = store.get("kk_near", false), nearKm = store.get("kk_nearkm", 10), nearAB = store.get("kk_nearab", false), nearLayer = null;
const nf0 = new Intl.NumberFormat("nb-NO");
const kK = v => v >= 1e6 ? (v / 1e6).toLocaleString("nb-NO", { maximumFractionDigits: 1 }) + " mill." : nf0.format(Math.round(v / 1000)) + " k";
function routePoly(c) {
  const pts = [];
  c.items.forEach(it => { if (it.leg && it.leg.geom && it.leg.geom.length > 1) pts.push(...it.leg.geom); else if (it.pt) pts.push(it.pt) });
  return pts;
}
function distToRoute(p, poly) {
  const k = Math.cos(p[0] * Math.PI / 180), xy = q => [q[1] * 111.32 * k, q[0] * 110.57];
  const P = xy(p); let best = Infinity, along = 0, acc = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const A = xy(poly[i]), B = xy(poly[i + 1]), dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy, len = Math.sqrt(L2);
    const t = L2 ? Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L2)) : 0;
    const d = Math.hypot(P[0] - (A[0] + t * dx), P[1] - (A[1] + t * dy));
    if (d < best) { best = d; along = acc + t * len }
    acc += len;
  }
  return { d: best, along };
}
function nearCustomers() {
  const c = computed[active]; if (!c) return [];
  const poly = routePoly(c); if (poly.length < 2) return [];
  const inPlan = new Set(plan.data.dager.flatMap(d => d.stopp.map(x => x.k)));
  const pad = nearKm / 110;
  let s = 90, n = -90, w = 180, e = -180;
  poly.forEach(p => { s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]) });
  const padLon = pad / Math.cos(((s + n) / 2) * Math.PI / 180);
  return KK().DATA.filter(x => !x.pro && x.lat != null && !inPlan.has(x.k) && (!nearAB || x.s === "A" || x.s === "B") && x.lat >= s - pad && x.lat <= n + pad && x.lon >= w - padLon && x.lon <= e + padLon)
    .map(x => ({ c: x, ...distToRoute([x.lat, x.lon], poly) })).filter(r => r.d <= nearKm).sort((a, b) => a.along - b.along);
}
function addNear(k) {
  const c = kunde(k), d = day(); if (!c) return;
  if (d.stopp.some(x => x.k === k)) { flash(`${c.n} er allerede med denne dagen.`); return }
  if (c.lat == null) { d.stopp.push({ uid: uid(), k, min: plan.data.besokMin || 60, avtalt: "" }); flash(`${c.n} lagt inn sist i dagen (mangler kartposisjon).`); change(); return }
  const pt = [c.lat, c.lon], comp = computed[active];
  const pts = d.stopp.map(stopPt);
  const startPt = comp && comp.items[0].pt, endPt = d.slutt && d.slutt.lat != null ? [d.slutt.lat, d.slutt.lon] : null;
  let bestI = d.stopp.length, bestCost = Infinity;
  for (let i = 0; i <= d.stopp.length; i++) {
    const prev = i === 0 ? startPt : pts[i - 1], next = i < d.stopp.length ? pts[i] : endPt;
    if (!prev) continue;
    const cost = hav(prev, pt) + (next ? hav(pt, next) - hav(prev, next) : 0);
    if (cost < bestCost) { bestCost = cost; bestI = i }
  }
  d.stopp.splice(bestI, 0, { uid: uid(), k, min: plan.data.besokMin || 60, avtalt: "" });
  flash(`${c.n} lagt inn som besøk ${active + 1}.${bestI + 1}.`);
  change();
}
function nearHtml(ro) {
  if (ro) return "";
  const c = computed[active]; if (!c || routePoly(c).length < 2) return "";
  const list = nearCustomers();
  return `<div class="near">
    <div class="nearhead"><button type="button" class="linkbtn" id="nearToggle" aria-expanded="${nearOpen}">${nearOpen ? "▾" : "▸"} Kunder langs ruta (${list.length})</button>
      <label class="chk"><input type="checkbox" id="nearAB" ${nearAB ? "checked" : ""}> Bare A/B</label><label>innen <select id="nearKm">${[2, 5, 10, 20, 30].map(v => `<option value="${v}" ${v === nearKm ? "selected" : ""}>${v} km</option>`).join("")}</select></label></div>
    ${nearOpen ? (list.length ? `<div class="nearlist">${list.map(r => `<div class="nrow"><button type="button" class="ib add" data-near="${esc(r.c.k)}" aria-label="Legg ${esc(r.c.n)} til i ruta">+</button>
        <div><b>${esc(r.c.n)}</b><span>${esc(r.c.ps)} · ${r.d < 1 ? "<1" : r.d.toFixed(r.d < 10 ? 1 : 0)} km fra ruta</span></div>
        <span class="nmeta"><span class="seg ${esc(r.c.s)}">${esc(r.c.s)}</span>${kK(r.c.t)}</span></div>`).join("")}</div>` : `<div class="status">Ingen andre kunder innen ${nearKm} km fra ruta.</div>`) : ""}
  </div>`;
}
function drawNear() {
  const map = KK().map; if (!map) return;
  if (!nearLayer) nearLayer = L.layerGroup().addTo(map);
  nearLayer.clearLayers();
  if (!open || !plan || !nearOpen || overview || readonly) return;
  nearCustomers().forEach(r => L.marker([r.c.lat, r.c.lon], { icon: L.divIcon({ className: "", html: `<div class="nearring"></div>`, iconSize: [30, 30], iconAnchor: [15, 15] }), interactive: false, zIndexOffset: -100 }).addTo(nearLayer));
}


/* ---------- fergeleier i kartet med avgangstabell ---------- */
async function departuresTable(fromKai, toKai, dateStr, crossMin, chosenMin) {
  const base = new Date(dateStr + "T00:00:00"), start = new Date(base.getTime() + 4 * 3600000);
  const d = await entur(`query($id:String!,$t:DateTime!){ stopPlace(id:$id){ name estimatedCalls(startTime:$t, timeRange:86400, numberOfDepartures:80, whiteListedModes:[water]){ expectedDepartureTime aimedDepartureTime cancellation destinationDisplay{frontText} serviceJourney{ line{ name } } } } }`, { id: fromKai.id, t: start.toISOString() });
  const w = toKai ? word(toKai.name) : "";
  const rows = (d.stopPlace ? d.stopPlace.estimatedCalls : [])
    .filter(c => goesTo(c, w))
    .filter(c => new Date(c.expectedDepartureTime) < new Date(base.getTime() + 28 * 3600000));
  if (!rows.length) return `<div class="status">Fant ingen avganger denne dagen.</div>`;
  return `<table class="fttab"><thead><tr><th>Avgang</th><th>Ankomst ca.</th><th>Til</th></tr></thead><tbody>${rows.map(c => {
    const m = (new Date(c.expectedDepartureTime) - base) / 60000, sel = chosenMin != null && Math.abs(m - chosenMin) < 1;
    return `<tr class="${sel ? "sel" : ""}${c.cancellation ? " cx" : ""}"><td>${hm(m)}${sel ? " ←" : ""}</td><td>${hm(m + crossMin)}</td><td>${esc(c.destinationDisplay.frontText)}${c.cancellation ? " (innstilt)" : ""}</td></tr>`;
  }).join("")}</tbody></table>`;
}
function ferryPopup(f, dateStr) {
  const el = document.createElement("div"); el.className = "pop ferrypop";
  let dir = 0;
  const draw = async () => {
    const A = dir === 0 ? f.fraKai : f.tilKai, B = dir === 0 ? f.tilKai : f.fraKai;
    el.innerHTML = `<h4>⛴ ${esc(f.navn)}</h4>
      <div class="ftdir"><button type="button" class="chip" data-dir="0" aria-pressed="${dir === 0}">${esc(kaiNavn(f.fraKai.name))} → ${esc(f.tilKai ? kaiNavn(f.tilKai.name) : "")}</button>${f.tilKai ? `<button type="button" class="chip" data-dir="1" aria-pressed="${dir === 1}">${esc(kaiNavn(f.tilKai.name))} → ${esc(kaiNavn(f.fraKai.name))}</button>` : ""}</div>
      <div class="status">${esc(dato(dateStr))} · overfart ca. ${f.min} min · være på kaia 10 min før</div>
      <div class="ftbody"><div class="status">Henter avganger fra Entur …</div></div>
      <a href="https://entur.no" target="_blank" rel="noopener">Åpne i Entur ↗</a>`;
    el.querySelectorAll("[data-dir]").forEach(b => b.onclick = e => { e.stopPropagation(); dir = +b.dataset.dir; draw() });
    try {
      const body = el.querySelector(".ftbody");
      body.innerHTML = await departuresTable(A, B, dateStr, f.min, dir === 0 ? f.avgang : null);
      const sel = body.querySelector("tr.sel"); if (sel) body.scrollTop = Math.max(0, sel.offsetTop - 60);
    }
    catch (e) { el.querySelector(".ftbody").innerHTML = `<div class="status">Kunne ikke hente avganger: ${esc(e.message)}</div>` }
  };
  draw();
  return el;
}
function drawFerries(layer, c, di) {
  const d = plan.data.dager[di];
  c.items.forEach(it => (it.leg && it.leg.ferger || []).forEach(f => {
    if (!f.fra) return;
    const mk = (pt, main) => L.marker(pt, { icon: L.divIcon({ className: "", html: `<div class="ferryicon${main ? "" : " small"}" title="${esc(f.navn)}">⛴</div>`, iconSize: main ? [30, 30] : [24, 24], iconAnchor: main ? [15, 15] : [12, 12] }), zIndexOffset: 1200 })
      .bindTooltip(`${esc(f.navn)}${f.avgang != null && main ? ` · avgang ${hm(f.avgang)}` : ""} · klikk for fergetider`, { direction: "top" });
    const pop = () => f.fraKai ? ferryPopup(f, d.dato) : `<div class="pop"><h4>⛴ ${esc(f.navn)}</h4><div class="status">Fant ikke fergekaia i Entur.</div><a href="https://entur.no" target="_blank" rel="noopener">Søk i Entur ↗</a></div>`;
    const add = m => m.bindPopup(pop, { maxWidth: 320, minWidth: 270 }).on("popupopen", () => m.closeTooltip()).addTo(layer);
    add(mk(f.fra, true));
    if (f.til) add(mk(f.til, false));
  }));
}

/* ---------- kart ---------- */
// Én farge per dag (gjentas etter sju dager). Første og siste etappe tegnes i mørkere nyanse.
const DAYC = ["#1d5aa8", "#c2410c", "#15803d", "#7e22ce", "#b45309", "#0e7490", "#be185d"];
const dayColor = i => DAYC[i % DAYC.length];
function shade(hex, f) { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, m = v => Math.round(v * f).toString(16).padStart(2, "0"); return "#" + m(r) + m(g) + m(b) }
let overview = false, legendEl = null;
function drawPlan() {
  const map = KK().map; if (!map) return;
  drawNear();
  if (!planLayer) planLayer = L.layerGroup().addTo(map);
  planLayer.clearLayers();
  drawLegend();
  if (!open || !plan) return;
  computed.forEach((c, di) => {
    if (!c) return;
    const act = di === active, col = dayColor(di), dark = shade(col, .55);
    const show = overview || act;
    const legs = c.items.filter(it => it.leg && it.leg.geom);
    legs.forEach(it => {
      const firstLeg = it === c.items.find(x => x.leg);
      const lastLeg = it.kind === "slutt";
      const isEdge = overview && (firstLeg || lastLeg);
      L.polyline(it.leg.geom, {
        color: show ? (isEdge ? dark : col) : css("--muted"),
        weight: show ? (isEdge ? 6 : 4.5) : 3, opacity: show ? .9 : .4,
        dashArray: it.leg.est ? "6 8" : null, interactive: false
      }).addTo(planLayer);
    });
    if (!show) return;
    drawFerries(planLayer, c, di);
    c.items.forEach(it => {
      if (!it.pt) return;
      const bg = it.kind === "kunde" ? col : dark;
      const label = it.n;
      const cls = it.kind === "start" ? "pn start" : it.kind === "slutt" ? "pn end" : it.kind === "avtale" ? "pn avt" : "pn";
      const kunde = it.kind === "kunde" && it.st && it.st.k && !it.st.virtuell;
      const mk = L.marker(it.pt, { icon: L.divIcon({ className: "", html: `<div class="${cls}${overview ? " ov" : ""}${kunde ? " klikk" : ""}" style="${overview ? `background:${bg};color:#fff` : ""}" ${kunde ? `title="Åpne kundekortet"` : ""}>${label}</div>`, iconSize: null, iconAnchor: [16, 14] }), zIndexOffset: 1000 + (act ? 100 : 0), interactive: kunde });
      // Besøk i ruta: trykk åpner kundekortet som vindu i kartet
      if (kunde) mk.on("click", () => KK().select(it.st.k));
      mk.addTo(planLayer);
    });
  });
}
function drawLegend() {
  const wrap = document.querySelector(".mapwrap"); if (!wrap) return;
  if (!legendEl) { legendEl = document.createElement("div"); legendEl.className = "daylegend"; wrap.appendChild(legendEl) }
  if (!open || !plan || !overview) { legendEl.hidden = true; return }
  legendEl.hidden = false;
  legendEl.innerHTML = `<b>${esc(plan.tittel)}</b>` + plan.data.dager.map((d, i) => { const c = computed[i];
    return `<button type="button" data-lg="${i}"><i style="background:${dayColor(i)};border-color:${shade(dayColor(i), .55)}"></i>Dag ${i + 1} · ${esc(dato(d.dato))}<span>${c ? `${c.visits} besøk · ${km(c.km)}` : ""}</span></button>` }).join("") +
    `<div class="lgnote"><i class="dk"></i>Mørkere strek: til første og fra siste kunde</div>`;
  legendEl.querySelectorAll("[data-lg]").forEach(b => b.onclick = () => { overview = false; active = +b.dataset.lg; hotelMode = false; clearHotels(); render(); drawPlan(); fitDay() });
}
function fitAll() {
  const map = KK().map, pts = [];
  computed.forEach(c => c && c.items.forEach(i => { if (i.pt) pts.push(i.pt); if (i.leg && i.leg.geom) pts.push(...i.leg.geom) }));
  if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(.08), { maxZoom: 11 });
}
function fitDay() {
  if (overview) return fitAll();
  const c = computed[active], map = KK().map; if (!c || !map) return;
  const pts = c.items.filter(i => i.pt).map(i => i.pt);
  c.items.forEach(i => { if (i.leg && i.leg.geom) pts.push(...i.leg.geom) });
  if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(.15), { maxZoom: 12 });
}
let wantFit = true;
/* ---------- visning ---------- */
let recomputeSeq = 0;
function recompute() {
  computing = (async () => {
    const seq = ++recomputeSeq;
    render();
    const res = [];
    for (const [i, d] of plan.data.dager.entries()) res.push(await computeDay(d, i));
    if (seq !== recomputeSeq) return;
    computed = res; render(); drawPlan();
    if (wantFit) { wantFit = false; fitDay() }
  })();
  return computing;
}
function renderPicker() {
  const sel = $("plPick"); if (!sel) return;
  const mine = me().epost;
  const opt = p => `<option value="${p.id}" ${plan && plan.id === p.id ? "selected" : ""}>${esc(p.tittel)}${p.laget_av !== mine ? ` · ${esc(kollNavn(p.laget_av))}` : ""}</option>`;
  const egne = plans.filter(p => p.laget_av === mine), delt = plans.filter(p => p.laget_av !== mine && (p.delt_med || []).includes(mine)), andre = plans.filter(p => p.laget_av !== mine && !(p.delt_med || []).includes(mine));
  sel.innerHTML = `<option value="">${plan && !plan.id ? "Ny rute (ikke lagret)" : "Velg rute …"}</option>` +
    (egne.length ? `<optgroup label="Mine ruter">${egne.map(opt).join("")}</optgroup>` : "") +
    (delt.length ? `<optgroup label="Delt med meg">${delt.map(opt).join("")}</optgroup>` : "") +
    (andre.length ? `<optgroup label="Andre selgere">${andre.map(opt).join("")}</optgroup>` : "");
}
// Ikke tegn panelet på nytt midt i et klikk (blur → change → render ville ellers sluke klikket)
let holdRender = false, pendingRender = false;
document.addEventListener("pointerdown", e => { if (e.target.closest && e.target.closest("#planner")) holdRender = true }, true);
const releaseRender = () => setTimeout(() => { if (!holdRender) return; holdRender = false; if (pendingRender) { pendingRender = false; render() } }, 0);
document.addEventListener("pointerup", releaseRender, true);
document.addEventListener("pointercancel", releaseRender, true);
function render() {
  if (holdRender) { pendingRender = true; return }
  const ae = document.activeElement; if (ae && ae.matches && ae.matches("#planner textarea[data-note-u]")) { pendingRender = true; ae.addEventListener("blur", () => { if (pendingRender) { pendingRender = false; render() } }, { once: true }); return }
  pendingRender = false;
  const P = $("planner"); if (!P || !open) return;
  if (!plan) { P.innerHTML = `<div class="empty">Laster ruter …</div>`; return }
  const D = plan.data, c = computed[active];
  const tot = computed.reduce((a, x) => x ? { km: a.km + x.km, drive: a.drive + x.driveMin, v: a.v + x.visits } : a, { km: 0, drive: 0, v: 0 });
  const ro = readonly ? "disabled" : "";
  P.innerHTML = `
  <div class="plhead">
    <div class="plrow"><select id="plPick" aria-label="Velg rute"></select><button type="button" class="btn" id="plNew">Ny rute</button><button type="button" class="btn" id="plIcs" title="Last ned som kalenderfil for Outlook">Til Outlook</button><button type="button" class="btn" id="plPdf" title="Last ned oppsummering som PDF">PDF</button><button type="button" class="btn" id="plFlyTog" aria-pressed="${flyOpen}" title="Søk etter flyavganger og korrespondanser">✈ Flyreise</button>${plan.id && isOwner() ? `<button type="button" class="btn" id="plShare" aria-pressed="${shareOpen}">Del${(plan.delt_med || []).length ? ` (${plan.delt_med.length})` : ""}</button>` : ""}${isOwner() ? `<button type="button" class="btn danger" id="plDel" title="Slett hele ruta">${delPlanArm ? "Trykk igjen for å slette" : "Slett rute"}</button>` : ""}</div>
    ${shareHtml()}
    ${window.KKInv ? window.KKInv.html({ pendingOnly: true }) : ""}
    <div class="plrow"><input id="plTitle" class="pltitle" value="${esc(plan.tittel)}" aria-label="Navn på ruten" ${ro}></div>
    ${readonly ? `<div class="box warn">Ruta er laget av ${esc(kollNavn(plan.laget_av))}${(plan.delt_med || []).includes(me().epost) ? " og delt med deg" : ""}. Du kan lese den, men bare ${esc(kollNavn(plan.laget_av))} kan endre den.</div>` : ""}
    <div class="plrow small">
      <label>Standard besøk <input type="number" id="plMin" min="5" step="5" value="${D.besokMin}" ${ro}> min</label>
      <label title="Planleggeren sammenligner kjøring rundt med kjøring via fergesamband (med ekte avganger fra Entur)">Ferge <select id="plFergeMode" ${ro}><option value="auto" ${(D.ferge || "auto") === "auto" ? "selected" : ""}>Velg raskeste</option><option value="vei" ${D.ferge === "vei" ? "selected" : ""}>Unngå ferge</option></select></label>
      <label class="chk"><input type="checkbox" id="plPause" ${D.pause ? "checked" : ""} ${ro}> 30 min pause per 4 t kjøring</label>
      <label title="Brukes når ruteplanen for fergen ikke finnes">Ventetid ferge uten ruteplan <input type="number" id="plFerge" min="0" step="5" value="${+D.fergeVent || 0}" ${ro}> min</label>
    </div>
    <div class="plsum">${D.dager.length} dag${D.dager.length > 1 ? "er" : ""} · ${tot.v} besøk · ${km(tot.km)} · kjøring ${dur(tot.drive)} <span class="status" id="plStatus"></span></div>
    <div class="pltabs" role="tablist"><button type="button" class="chip ovbtn" id="plOverview" aria-pressed="${overview}">Hele ruta</button>${D.dager.map((d, i) => `<button type="button" role="tab" class="chip" data-day="${i}" aria-pressed="${!overview && i === active}"><span class="dot" style="background:${dayColor(i)}"></span>Dag ${i + 1} · ${esc(dato(d.dato))}</button>`).join("")}${readonly ? "" : `<button type="button" class="chip add" id="plAddDay">+ Dag</button>`}</div>
  </div>
  <div class="plbody">
    ${flyPanelHtml(ro)}
    ${dayHtml(D.dager[active], c, ro)}
    <div class="flash" id="plFlash" hidden></div>
  </div>`;
  renderPicker();
  bind();
  showFlash();
}
function startHtml(d, ro) {
  const s = d.start;
  const typeSel = `<select id="stType" ${ro}>${[["hjem", "Hjemme"], ["hotell", "Hotell"], ["fly", "Fly"]].map(([v, l]) => `<option value="${v}" ${s.type === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  if (s.type === "fly") return `${typeSel}
    <select id="stFly" ${ro}>${FLYPLASSER.map(f => `<option value="${f[0]}" ${s.flyplass === f[0] ? "selected" : ""}>${f[1]} (${f[0]})</option>`).join("")}</select>
    <label>Landing <input type="time" id="stKl" value="${esc(s.kl)}" ${ro}></label>
    <select id="stTrans" ${ro}><option value="leiebil" ${s.transport !== "taxi" ? "selected" : ""}>Leiebil</option><option value="taxi" ${s.transport === "taxi" ? "selected" : ""}>Taxi</option></select>`;
  return `${typeSel}
    <input id="stNavn" class="grow" value="${esc(s.navn || "")}" placeholder="${s.type === "hjem" ? "Hjemmeadresse" : "Hotell eller adresse"}" ${ro}>
    <label>Avreise <input type="time" id="stKl" value="${esc(s.kl)}" ${ro}></label>`;
}
function fergeValg(L, si, ro) {
  const a = L && L.alt; if (!a || ro) return "";
  const m = a.mode || "auto";
  // Vis valget når det finnes to alternativer, når ruta har ferje, eller når et valg er låst
  if (!((a.vei != null && a.ferge != null) || (L.ferger && L.ferger.length) || m !== "auto")) return "";
  const b = (v, l) => `<button type="button" class="chip" data-fg="${si}" data-v="${v}" aria-pressed="${m === v}">${l}</button>`;
  const diff = a.vei != null && a.ferge != null ? Math.round(a.vei - a.ferge) : null;
  const txt = diff == null ? (a.vei == null ? "Fant ingen rute uten ferje" : "Fant ingen fergeforbindelse") + (a.vei != null ? ` · kun vei ${dur(a.vei)}` : "") + (a.ferge != null ? ` · via ferge ${dur(a.ferge)}` : "")
    : `${diff > 0 ? `Ferge sparer ${dur(diff)}` : diff < 0 ? `Kun vei er ${dur(-diff)} raskere` : "Like raskt"} · kun vei ${dur(a.vei)} · via ferge ${dur(a.ferge)} (inkl. ventetid)`;
  return `<div class="fgvalg"><span>${txt}${m !== "auto" ? ` · <b>låst: ${m === "vei" ? "kun vei" : "via ferge"}</b>` : ""}</span>${b("auto", "Raskeste")}${b("vei", "Kun vei")}${b("ferge", "Via ferge")}</div>`;
}
function legHtml(L, si, ro, veg) {
  if (!L) return "";
  if (L.km < 0.2) return `<div class="leg">↓ Samme sted</div>`;
  const fer = (L.ferger || []).map(f => f.avgang != null
    ? `<div class="ferry">⛴ ${esc(f.navn)} · avgang <b>${hm(f.avgang)}</b>${f.vent > 0 ? ` (venter ${dur(f.vent)})` : ""} · overfart ${f.min} min</div>`
    : `<div class="ferry">⛴ ${esc(f.navn)} · overfart ${f.min} min + ${f.vent} min ventetid <span class="est">fant ikke ruteplan</span> · <a href="https://entur.no" target="_blank" rel="noopener">sjekk avganger</a></div>`).join("");
  return `<div class="leg">↓ Kjøring ${dur(L.driveMin != null ? L.driveMin : L.min)} · ${km(L.km)}${L.pauses ? ` · + ${L.pauses * PAUSE_MIN} min pause` : ""}${L.est ? ` <span class="est">anslått</span>` : ""}${fer}${vegHtml(veg)}${fergeValg(L, si, ro)}</div>`;
}
function dayHtml(d, c, ro) {
  const it = c ? c.items : null;
  const s = d.start;
  const startLbl = s.type === "fly" ? `Landing ${esc(s.flyplass || "")} ${esc(s.kl)}${s.flyInfo ? ` (${esc(s.flyInfo)})` : ""} · ${s.transport === "taxi" ? "taxi" : "leiebil"}, kjører ${hm(it ? it[0].t : null)}` : `Avreise ${esc(s.kl)}`;
  let h = `<div class="day">
    <div class="plrow small"><label>Dato <input type="date" id="dDate" value="${esc(d.dato)}" ${ro}></label>${!ro && plan.data.dager.length > 1 ? `<button type="button" class="linkbtn" id="dDel">Fjern dagen</button>` : ""}</div>
    <div class="step start"><span class="pn start">${SYM[s.type] || "S"}</span><div class="sbody"><b>${s.type === "fly" ? "Fly" : s.type === "hotell" ? "Fra hotell" : "Hjemmefra"}</b><div class="mut">${startLbl}</div><div class="plrow wrap">${startHtml(d, ro)}</div></div></div>`;
  if (!it) h += `<div class="status">Regner ut kjøretider …</div>`;
  else {
    const N = d.stopp.length;
    const dayOpts = si => plan.data.dager.length > 1 ? `<label>Flytt til <select data-mvday="${si}" ${ro}><option value="">–</option>${plan.data.dager.map((dd, j) => j === active ? "" : `<option value="${j}">Dag ${j + 1} · ${esc(dato(dd.dato))}</option>`).join("")}</select></label>` : "";
    const ctrls = (x) => ro ? "" : `<span class="mv"><button type="button" class="ib" data-mv="${x.si}" data-d="-1" aria-label="Flytt opp" ${x.si === 0 ? "disabled" : ""}>↑</button><button type="button" class="ib" data-mv="${x.si}" data-d="1" aria-label="Flytt ned" ${x.si === N - 1 ? "disabled" : ""}>↓</button><button type="button" class="ib" data-rm="${x.si}" aria-label="Fjern">×</button></span>`;
    it.filter(x => x.kind === "kunde" || x.kind === "avtale" || x.kind === "lunsj").forEach(x => {
      if (x.kind === "lunsj") {
        const lu = d.lunsj || {};
        h += `<div class="step lunsj"><span class="pn lun">🍽</span><div class="sbody">
          <b>Lunsj</b>${x.underveis ? ` <span class="mut">underveis</span>` : ""}
          <div class="when"><b>${hm(x.begin)}–${hm(x.end)}</b>${x.fast ? "" : ` <span class="mut">· lagt inn automatisk</span>`}</div>
          <div class="plrow small">
            <label>Varighet <input type="number" min="10" step="5" id="luMin" value="${+lu.min || LUNSJ_MIN}" ${ro}> min</label>
            <label>Fast kl. <input type="time" id="luKl" value="${esc(lu.kl || "")}" ${ro}></label>
            ${ro ? "" : `<span class="mv"><button type="button" class="ib" id="luRm" aria-label="Fjern lunsj" title="Fjern lunsj denne dagen">×</button></span>`}
          </div></div></div>`;
        return;
      }
      h += legHtml(x.leg, x.si, ro, x.veg);
      if ((x.kind === "kunde" || x.kind === "avtale") && !x.skip && x.wait >= 10) h += `<div class="admtid">🗂 Ledig tid til adm / e-post: <b>${dur(x.wait)}</b> · ${hm(x.arr)}–${hm(x.begin)}</div>`;
      if (x.kind === "avtale" && x.st.virtuell) {
        h += `<div class="step avt inv"><span class="pn avt">K</span><div class="sbody">
          <b>${esc(x.st.tittel)}</b> <span class="stbadge avtalt">✓ Godtatt</span>
          <div class="mut">Sammen med ${esc(kollNavn(x.st.med))}${x.st.adr ? " · " + esc(x.st.adr) : ""} · ankomst ${hm(x.arr)}${x.wait > 1 ? ` · ledig ${dur(x.wait)} før` : ""}</div>
          ${x.late ? `<div class="late">Rekker ikke møtet kl. ${esc(x.st.avtalt)}: ${dur(x.late)} for sent.</div>` : ""}
          <div class="when"><b>${hm(x.begin)}–${hm(x.end)}</b> <span class="mut">· tiden er satt av ${esc(kollNavn(x.st.med))}. Endre eller trekk deg under Kalender.</span></div>
          ${window.KKInv ? window.KKInv.noteHtml(x.st.ruteId, x.st.stoppUid) : ""}
        </div></div>`;
        return;
      }
      if (x.kind === "avtale") {
        const a = AVT[x.st.kat] || {};
        h += `<div class="step avt"><span class="pn avt">${esc(x.n)}</span><div class="sbody">
          <b>${esc(avtNavn(x.st))}</b>
          <div class="mut">${a.sted ? esc(x.st.adr || x.st.sted || "Mangler sted") : esc(a.l || "Avtale")}${a.avd || (a.sted && x.pt) ? ` · ankomst ${hm(x.arr)}` : ""}${a.sted && x.pt ? ` · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((x.st.sted || "") + (x.st.adr ? ", " + x.st.adr : "") || x.pt.join(","))}" target="_blank" rel="noopener">Google Maps ↗</a>` : ""}${x.wait > 1 ? ` · ledig ${dur(x.wait)} før` : ""}</div>
          ${x.late ? `<div class="late">Rekker ikke kl. ${esc(x.st.avtalt)}: ${dur(x.late)} for sent.</div>` : ""}
          <div class="when"><b>${hm(x.begin)}–${hm(x.end)}</b></div>
          <div class="plrow small">
            <select data-i="${x.si}" data-f="kat" ${ro}>${Object.entries(AVT).map(([k, v]) => `<option value="${k}" ${x.st.kat === k ? "selected" : ""}>${v.l}</option>`).join("")}</select>
            <input class="grow" data-i="${x.si}" data-f="tittel" value="${esc(x.st.tittel || "")}" placeholder="Beskrivelse (valgfritt)" ${ro}>
          </div>
          ${noteField(x.st, ro)}
          <div class="plrow small">
            <label>Varighet <input type="number" min="5" step="5" data-i="${x.si}" data-f="min" value="${esc(x.st.min)}" ${ro}> min</label>
            <label>Kl. <input type="time" data-i="${x.si}" data-f="avtalt" value="${esc(x.st.avtalt || "")}" ${ro}></label>
            ${dayOpts(x.si)}${ctrls(x)}
          </div></div></div>`;
        return;
      }
      if (x.skip) {
        h += `<div class="step skip"><span class="pn">–</span><div class="sbody">
          <b>${esc(x.c ? x.c.n : x.st.k)}</b> <span class="stbadge ${esc(x.st.status)}">${x.st.status === "avlyst" ? "Avlyst" : "Utsatt"}</span>
          <div class="mut">Regnes ikke med i ruta.${x.st.kontakt ? " Kontakt: " + esc(x.st.kontakt) : ""}</div>
          <div class="plrow small"><label>Status <select data-i="${x.si}" data-f="status" ${ro}>${STATUS.map(([v, l]) => `<option value="${v}" ${x.st.status === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>${dayOpts(x.si)}${ctrls(x)}</div></div></div>`;
        return;
      }
      h += `<div class="step"><span class="pn">${x.n}</span><div class="sbody">
        <b>${esc(x.c ? x.c.n : x.st.k)}</b>
        <div class="mut">${esc(x.c ? [x.c.adr, x.c.ps].filter(Boolean).join(", ") : "")} · ankomst ${hm(x.arr)}${x.c ? ` · <a href="${mapsUrl(x.c)}" target="_blank" rel="noopener">Google Maps ↗</a>` : ""}</div>
        ${x.late ? `<div class="late">Rekker ikke avtalen kl. ${esc(x.st.avtalt)}: ${dur(x.late)} for sent.</div>` : ""}
        <div class="when">Besøk <b>${hm(x.begin)}–${hm(x.end)}</b> <span class="stbadge ${esc(x.st.status || "planlagt")}">${x.st.status === "avtalt" ? "✓ Avtalt" : x.st.status === "utsatt" ? "Utsatt" : x.st.status === "avlyst" ? "Avlyst" : "Planlagt"}</span>${x.st.kontakt ? ` <span class="mut">· ${esc(x.st.kontakt)}</span>` : ""}</div>
        <div class="plrow small">
          <label>Status <select data-i="${x.si}" data-f="status" ${ro}>${STATUS.map(([v, l]) => `<option value="${v}" ${(x.st.status || "planlagt") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <input class="grow" data-i="${x.si}" data-f="kontakt" value="${esc(x.st.kontakt || "")}" placeholder="Kontaktperson som deltar" ${ro}>
        </div>
        <div class="plrow small wrap dlt">${(x.st.deltakere || []).map(e => { const sv = window.KKInv && plan.id ? window.KKInv.statusFor(plan.id, x.st.uid, e) : null, I = INVS[sv]; return `<span class="dchip ${sv || ""}" title="${I ? I[0] : "Invitasjon sendes når ruta lagres"}">${esc(kollNavn(e))}${I ? ` <i class="ist ${I[1]}">${I[0]}</i>` : ""}${ro ? "" : `<button type="button" data-dltrm="${x.si}" data-e="${esc(e)}" aria-label="Fjern ${esc(kollNavn(e))}">×</button>`}</span>` }).join("")}
          ${ro || !KOLL ? "" : `<select data-dlt="${x.si}" aria-label="Legg til kollega på besøket"><option value="">+ Kollega på besøket</option>${KOLL.filter(k => k.epost !== me().epost && !(x.st.deltakere || []).includes(k.epost)).map(k => `<option value="${esc(k.epost)}">${esc(k.navn)}</option>`).join("")}</select>`}</div>
        ${noteField(x.st, ro)}
        <div class="plrow small">
          <label>Varighet <input type="number" min="5" step="5" data-i="${x.si}" data-f="min" value="${esc(x.st.min)}" ${ro}> min</label>
          <label>Avtalt kl. <input type="time" data-i="${x.si}" data-f="avtalt" value="${esc(x.st.avtalt || "")}" ${ro}></label>
          ${dayOpts(x.si)}${ctrls(x)}
        </div></div></div>`;
    });
    const end = it.find(x => x.kind === "slutt");
    if (end) {
      h += legHtml(end.leg, "e", ro, end.veg);
      h += `<div class="step end"><span class="pn end">${end.n}</span><div class="sbody"><b>${d.slutt.type === "hjem" ? "Hjem" : esc(d.slutt.navn)}</b><div class="mut">Ankomst ${hm(end.arr)}${d.slutt.adr ? " · " + esc(d.slutt.adr) : ""}${end.senest != null ? ` · må være der senest ${hm(end.senest)}` : ""}</div>
        ${d.slutt.type === "fly" ? `${end.margin != null ? (end.margin < 0 ? `<div class="late">Rekker ikke flyet: ${dur(-end.margin)} for sent.</div>` : `<div class="mut">Margin ${dur(end.margin)} før flyet går.</div>`) : ""}
        ${d.slutt.flyInfo ? `<div class="mut">✈ ${esc(d.slutt.flyInfo)}</div>` : ""}
        <div class="plrow small wrap"><label>Flyet går kl. <input type="time" id="flyKl" value="${esc(d.slutt.avgang || "")}" ${ro}></label>
          <label>Til flyplassen <select id="flyTr" ${ro}><option value="leiebil" ${(d.slutt.transport || "leiebil") === "leiebil" ? "selected" : ""}>Levere leiebil (60 min før)</option><option value="taxi" ${d.slutt.transport === "taxi" ? "selected" : ""}>Taxi / blir satt av (45 min før)</option></select></label></div>` : ""}
        ${ro ? "" : `<button type="button" class="linkbtn" id="dEndRm">Fjern</button>`}</div></div>`;
    }
    if (!ro) {
      h += !d.stopp.length && !hotelMode ? `<div class="hint">Klikk på kundene i kartet i den rekkefølgen du vil besøke dem.</div>` : "";
      h += avtMode ? `<form class="avtform" id="avtForm">
          <b>Ny avtale</b>
          <div class="plrow small wrap">
            <select id="avKat">${Object.entries(AVT).filter(([, v]) => !v.skjult).map(([k, v]) => `<option value="${k}">${v.l}</option>`).join("")}</select>
            <input class="grow" id="avTit" placeholder="Beskrivelse (valgfritt)">
          </div>
          <div class="plrow small wrap" id="avStedRow" hidden>
            <label class="f grow">Sted eller adresse<input id="avSted" list="avStedList" placeholder="F.eks. Evenes lufthavn eller Storgata 1, 9405 Harstad" autocomplete="off"></label>
            <datalist id="avStedList">${FLYPLASSER.map(f => `<option value="${esc(f[1])}"></option>`).join("")}${(window.KKAvd || []).map(a => `<option value="${esc(a.navn + ", " + a.adresse + ", " + a.postnr + " " + a.sted)}"></option>`).join("")}</datalist>
          </div>
          <div class="plrow small wrap">
            <label>Kl. <input type="time" id="avKl"></label>
            <label>Varighet <input type="number" id="avMin" min="5" step="5" value="${AVT.teams.min}"> min</label>
          </div>
          <div class="mut">Med klokkeslett havner avtalen på riktig plass i dagen. Uten havner den sist, og du flytter den med ↑ ↓.</div>
          <div class="acts"><button class="btn pri" type="submit">Legg til</button><button class="btn" type="button" id="avCancel">Avbryt</button></div>
        </form>` : "";
      h += `<form class="addcust" id="acForm" autocomplete="off"><label class="f">Legg til kunde i dagen<input id="acQ" list="acList" placeholder="Skriv kundenavn eller sted …"></label><button class="btn" type="submit">Legg til</button></form>
        <datalist id="acList">${acOptions()}</datalist>`;
      const endPt = (() => { const cc = computed[active]; const l = cc && [...cc.items].reverse().find(i => i.pt && i.kind !== "slutt"); return l ? l.pt : null })();
      h += `<div class="acts endacts">
        <button type="button" class="btn" id="dAvt">+ Avtale</button>
        ${d.lunsj && d.lunsj.av ? `<button type="button" class="btn" id="dLunsj">+ Lunsj</button>` : ""}
        <button type="button" class="btn ${hotelMode ? "pri" : ""}" id="dHotel">${d.slutt && d.slutt.type === "hotell" ? "Bytt hotell" : "Avslutt med hotell"}</button>
        <button type="button" class="btn ${flyMode ? "pri" : ""}" id="dFly">${d.slutt && d.slutt.type === "fly" ? "Bytt flyplass" : "Avslutt på flyplass"}</button>
        <button type="button" class="btn" id="dHome">Kjør hjem</button></div>
        ${flyMode ? `<div class="hotels"><div class="status">Velg flyplassen reisen avsluttes på. Flytid og transport setter du etterpå.</div><div class="hlist">${FLYPLASSER.map(f => `<button type="button" class="hrow" data-fly="${esc(f[0])}"><b>${esc(f[1])}</b><span>${esc(f[0])}${endPt ? ` · ${hav(endPt, [f[2], f[3]]).toFixed(0)} km` : ""}</span></button>`).join("")}</div></div>` : ""}`;
      if (hotelMode) h += `<div class="hotels"><label class="f">Søk hotell<input id="hQ" value="${esc(hotelQ)}" placeholder="F.eks. Scandic, Thon, Svolvær …" autocomplete="off"></label><div id="plHotels">${hotelsHtml()}</div>
        <button type="button" class="linkbtn" id="hAgain" title="Henter ferske data fra OpenStreetMap (tar opptil 1 minutt)">Hent ferskt hotellregister</button>
        <form id="hForm" class="fixrow"><label class="f">Eller skriv adressen<input id="hAdr" placeholder="Torget 1, 8300 Svolvær"></label><button class="btn" type="submit">Bruk</button></form>
        <button type="button" class="linkbtn" id="hCancel">Avbryt</button></div>`;
    }
    h += `<div class="daysum">Dag ${active + 1}: ${c.visits} besøk · kjøring ${dur(c.driveMin)} · ${km(c.km)} · ferdig ${hm(c.end)}${(() => { const v = c.items.filter(x => (x.kind === "kunde" || x.kind === "avtale") && !x.skip && x.wait >= 10).reduce((s, x) => s + x.wait, 0); return v ? ` · 🗂 ${dur(v)} ledig til adm` : "" })()}${c.est ? " · noen kjøretider er anslått" : ""}${c.ferger.length ? ` · ⛴ ${c.ferger.length} ferge${c.ferger.length > 1 ? "r" : ""}` : ""}${c.warn.map(w => `<div class="late">${esc(w)}</div>`).join("")}</div>`;
    h += nearHtml(ro);
  }
  return h + `</div>`;
}
function bind() {
  const D = plan.data, d = D.dager[active];
  $("plPick").onchange = e => { if (e.target.value) openPlan(e.target.value) };
  $("plIcs").onclick = exportIcs;
  if (window.KKInv) { window.KKInv.bind($("planner")); window.KKInv.bindNotes($("planner")) }
  $("plPdf").onclick = exportPdf;
  if ($("plShare")) $("plShare").onclick = async () => { shareOpen = !shareOpen; render(); if (shareOpen) { await loadKolleger(); render() } };
  document.querySelectorAll("#planner [data-share]").forEach(cb => cb.onchange = () => { const e = cb.dataset.share, s = new Set(plan.delt_med || []); cb.checked ? s.add(e) : s.delete(e); plan.delt_med = [...s]; scheduleSave(); render() });
  if ($("plDel")) $("plDel").onclick = () => {
    if (!delPlanArm) { delPlanArm = true; render(); clearTimeout(deletePlan.t); deletePlan.t = setTimeout(() => { delPlanArm = false; render() }, 4000); return }
    delPlanArm = false; clearTimeout(deletePlan.t); deletePlan();
  };
  $("plOverview").onclick = () => { overview = !overview; hotelMode = false; clearHotels(); render(); drawPlan(); fitDay() };
  $("plNew").onclick = () => { plan = newPlan(); plan.laget_av = me().epost; readonly = false; active = 0; computed = []; recompute(); };
  bindFly();
  if (readonly) { document.querySelectorAll("#planner [data-day]").forEach(b => b.onclick = () => { overview = false; active = +b.dataset.day; hotelMode = false; render(); drawPlan(); fitDay() }); return }
  $("plTitle").oninput = e => { plan.tittel = e.target.value; scheduleSave() };
  $("plMin").onchange = e => { D.besokMin = Math.max(5, +e.target.value || 60); scheduleSave() };
  $("plFergeMode").onchange = e => { D.ferge = e.target.value; change() };
  document.querySelectorAll("#planner [data-fg]").forEach(b => b.onclick = () => { const k = b.dataset.fg, tgt = k === "e" ? d.slutt : d.stopp[+k]; if (!tgt) return; tgt.ferge = b.dataset.v === "auto" ? undefined : b.dataset.v; change() });
  $("plPause").onchange = e => { D.pause = e.target.checked; change() };
  if ($("nearToggle")) $("nearToggle").onclick = () => { nearOpen = !nearOpen; store.set("kk_near", nearOpen); render(); drawNear() };
  if ($("nearAB")) $("nearAB").onchange = e => { nearAB = e.target.checked; store.set("kk_nearab", nearAB); render(); drawNear() };
  if ($("nearKm")) $("nearKm").onchange = e => { nearKm = +e.target.value; store.set("kk_nearkm", nearKm); render(); drawNear() };
  document.querySelectorAll("#planner [data-near]").forEach(b => b.onclick = () => addNear(b.dataset.near));
  $("plFerge").onchange = e => { D.fergeVent = Math.max(0, +e.target.value || 0); change() };
  document.querySelectorAll("#planner [data-day]").forEach(b => b.onclick = () => { overview = false; active = +b.dataset.day; hotelMode = false; clearHotels(); render(); drawPlan(); fitDay() });
  $("plAddDay").onclick = addDay;
  $("dDate").onchange = e => { d.dato = e.target.value; scheduleSave(); render() };
  if ($("dDel")) $("dDel").onclick = () => {
    if (!delArm) { delArm = true; $("dDel").textContent = "Trykk igjen for å fjerne"; setTimeout(() => { delArm = false; const b = $("dDel"); if (b) b.textContent = "Fjern dagen" }, 3000); return }
    delArm = false; D.dager.splice(active, 1); active = Math.max(0, active - 1); change();
  };
  $("stType").onchange = e => {
    const t = e.target.value, home = homeOf(), prev = D.dager[active - 1];
    if (t === "hjem") d.start = { type: "hjem", navn: home.adresse, lat: home.lat, lon: home.lon, kl: d.start.kl || "06:00" };
    if (t === "hotell") d.start = prev && prev.slutt && prev.slutt.type === "hotell" ? { type: "hotell", navn: prev.slutt.navn, lat: prev.slutt.lat, lon: prev.slutt.lon, kl: "08:00" } : { type: "hotell", navn: "", lat: null, lon: null, kl: "08:00" };
    if (t === "fly") { const f = FLYPLASSER[0]; d.start = { type: "fly", flyplass: f[0], navn: f[1], lat: f[2], lon: f[3], kl: "08:00", transport: "leiebil" } }
    change();
  };
  $("stKl").onchange = e => { d.start.kl = e.target.value; delete d.start.flyInfo; change() };
  if ($("stFly")) $("stFly").onchange = e => { const f = FLYPLASSER.find(x => x[0] === e.target.value); Object.assign(d.start, { flyplass: f[0], navn: f[1], lat: f[2], lon: f[3] }); change() };
  if ($("stTrans")) $("stTrans").onchange = e => { d.start.transport = e.target.value; change() };
  if ($("stNavn")) $("stNavn").onchange = async e => {
    const v = e.target.value.trim(); if (!v) return;
    const g = await window.KKAdr.geocodeFree(v).catch(() => null);
    if (!g) { flash("Fant ikke adressen. Skriv gate, nummer og postnummer."); return }
    Object.assign(d.start, { navn: d.start.type === "hotell" && !/\d{4}/.test(v) ? v : `${g.adresse}, ${g.postnr} ${g.poststed}`, lat: g.lat, lon: g.lon });
    if (d.start.type === "hjem") store.set(homeKey(), { adresse: d.start.navn, lat: g.lat, lon: g.lon });
    change();
  };
  document.querySelectorAll("#planner [data-f]").forEach(inp => inp.onchange = () => {
    const s = d.stopp[+inp.dataset.i]; if (!s) return;
    const f = inp.dataset.f;
    if (f === "kat") { const old = AVT[s.kat]; s.kat = inp.value; if (!s.min || (old && +s.min === old.min)) s.min = AVT[s.kat].min }
    else s[f] = f === "min" ? Math.max(5, +inp.value || 60) : inp.value;
    if (f === "status" && inp.value === "avtalt" && !s.avtalt) { const it = computed[active] && computed[active].items.find(x => x.st === s); if (it && it.begin != null) s.avtalt = hm(it.begin) }
    change();
  });
  document.querySelectorAll('#planner input[data-f="min"]').forEach(inp => inp.oninput = () => {
    clearTimeout(inp._t); inp._t = setTimeout(() => { const s = d.stopp[+inp.dataset.i]; const v = +inp.value; if (!s || !(v >= 5) || +s.min === v) return; s.min = v; change() }, 700);
  });
  document.querySelectorAll("#planner [data-dlt]").forEach(sel => sel.onchange = () => { const st = d.stopp[+sel.dataset.dlt]; if (!st || !sel.value) return; addDeltaker(st, sel.value); change() });
  document.querySelectorAll("#planner [data-dltrm]").forEach(b => b.onclick = () => { const st = d.stopp[+b.dataset.dltrm]; if (!st) return; st.deltakere = (st.deltakere || []).filter(e => e !== b.dataset.e); change() });
  document.querySelectorAll("#planner [data-mvday]").forEach(sel => sel.onchange = () => {
    if (sel.value === "") return;
    const j = +sel.value, s = d.stopp.splice(+sel.dataset.mvday, 1)[0], t = D.dager[j];
    insertByTime(t, j, s);
    flash(`${isAvt(s) ? avtNavn(s) : (kunde(s.k) || {}).n || "Besøket"} er flyttet til dag ${j + 1} (${dato(t.dato)}).`);
    change();
  });
  if ($("luMin")) $("luMin").onchange = e => { d.lunsj = { ...(d.lunsj || {}), min: Math.max(10, +e.target.value || LUNSJ_MIN) }; change() };
  if ($("luKl")) $("luKl").onchange = e => { d.lunsj = { ...(d.lunsj || {}), kl: e.target.value || "" }; change() };
  if ($("luRm")) $("luRm").onclick = () => { d.lunsj = { ...(d.lunsj || {}), av: true }; flash("Lunsj er fjernet for denne dagen. Legg den inn igjen med «+ Lunsj»."); change() };
  if ($("dLunsj")) $("dLunsj").onclick = () => { d.lunsj = { ...(d.lunsj || {}), av: false }; change() };
  if ($("acForm")) $("acForm").onsubmit = e => {
    e.preventDefault();
    const v = $("acQ").value.trim(); if (!v) return;
    const k = (v.match(/· ([^·]+)$/) || [])[1];
    let c = k && kunde(k.trim());
    if (!c) { const q = v.toLowerCase(); const hits = KK().DATA.filter(x => x.n.toLowerCase().includes(q)); if (hits.length === 1) c = hits[0]; else { flash(hits.length ? `${hits.length} treff. Velg kunden fra lista.` : "Fant ingen kunde med det navnet."); return } }
    addNear(c.k);
  };
  if ($("acQ")) $("acQ").onchange = () => { if (/· [^·]+$/.test($("acQ").value)) $("acForm").requestSubmit() };
  if ($("dAvt")) $("dAvt").onclick = () => { avtMode = !avtMode; render(); if (avtMode) $("avKat").focus() };
  if ($("avCancel")) $("avCancel").onclick = () => { avtMode = false; render() };
  if ($("avKat")) $("avKat").onchange = e => { $("avMin").value = AVT[e.target.value].min; $("avStedRow").hidden = !AVT[e.target.value].sted; if (AVT[e.target.value].sted) $("avSted").focus() };
  if ($("avtForm")) $("avtForm").onsubmit = async e => {
    e.preventDefault();
    const st = { uid: uid(), type: "avtale", kat: $("avKat").value, tittel: $("avTit").value.trim(), min: Math.max(5, +$("avMin").value || AVT[$("avKat").value].min), avtalt: $("avKl").value || "" };
    if (AVT[st.kat].sted) {
      const v = $("avSted").value.trim(); if (!v) { flash("Skriv stedet eller adressen."); return }
      const nv = v.toLowerCase(), fp = FLYPLASSER.find(f => f[1].toLowerCase() === nv || f[0].toLowerCase() === nv || (/lufthavn|flyplass/.test(nv) && nv.replace(/lufthavn|flyplass/g, " ").split(/\s+/).filter(w => w.length > 2).every(w => f[1].toLowerCase().includes(w))));
      if (fp) Object.assign(st, { sted: fp[1], lat: fp[2], lon: fp[3] });
      else {
        const g = await window.KKAdr.geocodeFree(v.replace(/^Lindab [^,]+,\s*/, "")).catch(() => null);
        if (!g) { flash("Fant ikke stedet. Skriv gate, nummer og postnummer, eller velg en flyplass fra lista."); return }
        Object.assign(st, { sted: /^\D+$/.test(v) || v.startsWith("Lindab") ? v.split(",")[0] : `${g.adresse}`, adr: `${g.adresse}, ${g.postnr} ${g.poststed}`, lat: g.lat, lon: g.lon });
      }
    }
    insertByTime(d, active, st);
    avtMode = false; flash(`${avtNavn(st)} er lagt inn.`); change();
  };
  document.querySelectorAll("#planner [data-mv]").forEach(b => b.onclick = () => { const i = +b.dataset.mv, j = i + +b.dataset.d; [d.stopp[i], d.stopp[j]] = [d.stopp[j], d.stopp[i]]; change() });
  document.querySelectorAll("#planner [data-rm]").forEach(b => b.onclick = () => { d.stopp.splice(+b.dataset.rm, 1); change() });
  if ($("dHotel")) $("dHotel").onclick = () => hotelMode ? (hotelMode = false, clearHotels(), render()) : showHotels();
  if ($("dFly")) $("dFly").onclick = () => { flyMode = !flyMode; hotelMode = false; clearHotels(); render() };
  document.querySelectorAll("#planner [data-fly]").forEach(b => b.onclick = () => { const f = FLYPLASSER.find(x => x[0] === b.dataset.fly); if (!f) return; flyMode = false; setEnd({ type: "fly", navn: f[1], kode: f[0], lat: f[2], lon: f[3], avgang: (d.slutt && d.slutt.avgang) || "", transport: (d.slutt && d.slutt.transport) || prof().flyTransport || "leiebil" }) });
  if ($("flyKl")) $("flyKl").onchange = e => { d.slutt.avgang = e.target.value; delete d.slutt.flyInfo; change() };
  if ($("flyTr")) $("flyTr").onchange = e => { d.slutt.transport = e.target.value; change() };
  if ($("dHome")) $("dHome").onclick = () => { const home = homeOf(); setEnd({ type: "hjem", navn: home.adresse, lat: home.lat, lon: home.lon }) };
  if ($("dEndRm")) $("dEndRm").onclick = () => { const was = d.slutt; d.slutt = null; hotelMode = false; clearHotels(); flash(was && was.type === "hotell" ? `${was.navn || "Hotellet"} er fjernet fra dagen.` : "Slutten av dagen er fjernet."); change() };
  bindHotelRows();
  if ($("hAgain")) $("hAgain").onclick = () => { hotelAll = null; loadHotelsNN.live = true; try { localStorage.removeItem(HOTEL_KEY) } catch (e) { } showHotels(false) };
  if ($("hQ")) $("hQ").oninput = e => { hotelQ = e.target.value; refreshHotels() };
  if ($("hCancel")) $("hCancel").onclick = () => { hotelMode = false; clearHotels(); render() };
  if ($("hForm")) $("hForm").onsubmit = async e => {
    e.preventDefault();
    const v = $("hAdr").value.trim(); if (!v) return;
    const g = await window.KKAdr.geocodeFree(v).catch(() => null);
    if (!g) { flash("Fant ikke adressen. Skriv gate, nummer og postnummer."); return }
    setEnd({ type: "hotell", navn: v, lat: g.lat, lon: g.lon, adr: `${g.adresse}, ${g.postnr} ${g.poststed}` });
  };
}


/* ---------- eksport til kalender (.ics) ---------- */
function icsEsc(t) { return String(t || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1") }
function icsTime(dateStr, min) {
  const d = new Date(dateStr + "T00:00:00"); d.setMinutes(Math.round(min));
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`;
}
function fold(line) { const out = []; while (line.length > 74) { out.push(line.slice(0, 74)); line = " " + line.slice(74) } out.push(line); return out.join("\r\n") }
function buildIcs() {
  const sum = summary(), now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lindab Kundekart Nord//NO", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE", "TZID:Europe/Oslo", "BEGIN:STANDARD", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "END:STANDARD",
    "BEGIN:DAYLIGHT", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "END:DAYLIGHT", "END:VTIMEZONE"];
  let uid = 0;
  const ev = (date, a, b, title, loc, desc) => {
    if (b - a < 1) return;
    L.push("BEGIN:VEVENT", `UID:${(plan.id || "ny")}-${uid++}@kundekart-nord`, `DTSTAMP:${now}`,
      `DTSTART;TZID=Europe/Oslo:${icsTime(date, a)}`, `DTEND;TZID=Europe/Oslo:${icsTime(date, b)}`,
      fold(`SUMMARY:${icsEsc(title)}`), ...(loc ? [fold(`LOCATION:${icsEsc(loc)}`)] : []), ...(desc ? [fold(`DESCRIPTION:${icsEsc(desc)}`)] : []), "END:VEVENT");
  };
  plan.data.dager.forEach((d, i) => {
    const s = sum[i]; if (!s) return;
    s.stopp.forEach(x => {
      const arr = x.ankomst;
      if (x.kjoring > 0) ev(d.dato, arr - x.kjoring, arr, `Kjøring til ${x.navn}`, "", `${plan.tittel} · dag ${i + 1}`);
      if (x.type === "kunde" && x.skip) return;
      if (x.type === "kunde") ev(d.dato, x.fra, x.til, `${x.status === "avtalt" ? "Kundemøte" : "Kundebesøk (ikke avtalt)"}: ${x.navn}`, x.sted, `Kundenr. ${x.k}${x.kontakt ? ` · Kontakt: ${x.kontakt}` : ""}${x.deltakere && x.deltakere.length ? ` · Fra Lindab: ${x.deltakere.join(", ")}` : ""} · ${x.status === "avtalt" ? "Avtalt" : "Planlagt"} · ${plan.tittel} · dag ${i + 1}`);
      else if (x.type === "avtale") ev(d.dato, x.fra, x.til, x.navn, x.sted, `${plan.tittel} · dag ${i + 1}`);
      else if (x.type === "lunsj") ev(d.dato, x.fra, x.til, x.underveis ? "Lunsj (underveis)" : "Lunsj", "", `${plan.tittel} · dag ${i + 1}`);
      else if (x.type === "fly" && d.slutt && toMin(d.slutt.avgang) != null) ev(d.dato, toMin(d.slutt.avgang), toMin(d.slutt.avgang) + 60, `Fly fra ${d.slutt.navn}`, d.slutt.navn, `${plan.tittel} · dag ${i + 1}`);
      else if (x.type === "hotell") ev(d.dato, arr, arr + 15, `Hotell: ${x.navn}`, x.sted, `Innsjekk · ${plan.tittel}`);
    });
  });
  L.push("END:VCALENDAR");
  return L.join("\r\n") + "\r\n";
}
async function exportIcs() {
  await computing;
  if (!computed.length) return;
  const blob = new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = (plan.tittel || "rute").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "_") + ".ics";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  flash("Kalenderfila er lastet ned. Åpne den for å legge hendelsene inn i Outlook.");
}

/* ---------- PDF-oppsummering ---------- */
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const e = document.createElement("script"); e.src = src; e.onload = res; e.onerror = () => rej(new Error("Kunne ikke laste " + src)); document.head.appendChild(e) }) }
async function exportPdf() {
  flash("Lager PDF …");
  await computing;
  try {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
  } catch (e) { flash(e.message); return }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth(), BLUE = [0, 61, 120];
  const sum = summary(), D = plan.data;
  const tot = computed.reduce((a, x) => x ? { km: a.km + x.km, drive: a.drive + x.driveMin, v: a.v + x.visits } : a, { km: 0, drive: 0, v: 0 });
  doc.setFont("helvetica", "bold"); doc.setFontSize(18); doc.setTextColor(...BLUE);
  doc.text(plan.tittel || "Rute", 14, 18);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(60);
  const first = D.dager[0], last = D.dager[D.dager.length - 1];
  doc.text(`Kundekart Nord · Lindab · ${dato(first.dato)}${D.dager.length > 1 ? " – " + dato(last.dato) : ""} · laget av ${kollNavn(plan.laget_av)}${plan.laget_av === me().epost && prof().telefon ? ` (${prof().telefon})` : ""}`, 14, 25);
  doc.text(`${D.dager.length} dag${D.dager.length > 1 ? "er" : ""} · ${tot.v} kundebesøk · ${Math.round(tot.km)} km · kjøring ${dur(tot.drive)}${(plan.delt_med || []).length ? " · delt med " + plan.delt_med.map(kollNavn).join(", ") : ""}`, 14, 30.5);
  let y = 38;
  // Fly og hotell samlet øverst
  const FL = Array.isArray(D.fly) ? D.fly.filter(l => l.valgt) : [];
  const flyNavn = k => { const f = flyplass(k); return f ? f[1].replace(/ lufthavn.*$/i, "") : k };
  const flyFor = info => info ? FL.find(l => l.valgt.txt === info) : null;
  const flyNr = l => l.valgt.txt.split(" ").filter(w => /^[A-Z0-9]{2}\d{1,4}$/.test(w)).join(" + ");
  const via = l => { const m = l.valgt.txt.match(/ via (.+)$/); return m ? m[1] : "" };
  if (FL.length) {
    const rader = [];
    FL.forEach((l, j) => {
      rader.push([dato(l.valgt.depDato), `Fly ${flyNr(l)}`, `${flyNavn(l.fra)} ${l.valgt.dep} til ${flyNavn(l.til)} ${l.valgt.arr}${via(l) ? `\nBytte i ${via(l)}` : ""}`, ""]);
      const nx = FL[j + 1];
      if (nx) {
        const netter = Math.max(0, Math.round((new Date(nx.valgt.depDato + "T12:00") - new Date(l.valgt.arrDato + "T12:00")) / 864e5));
        rader.push(["", netter ? `Hotell ${flyNavn(l.til)}` : `Opphold ${flyNavn(l.til)}`, netter ? `${l.hotell ? l.hotell.navn : "Ikke valgt"} · ${netter} ${netter === 1 ? "natt" : "netter"}${l.hotell && l.hotell.adr ? "\n" + l.hotell.adr : ""}` : "Samme dag videre", (l.transport || prof().flyTransport || "leiebil") === "taxi" ? "Drosje" : "Leiebil"]);
      }
    });
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...BLUE); doc.text("Fly og hotell", 14, y);
    doc.autoTable({ startY: y + 3, head: [["Dato", "Hva", "Detaljer", "Rundt i byen"]], body: rader,
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.8, valign: "top", lineColor: [220, 225, 232], lineWidth: .1 },
      headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" }, columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 42, fontStyle: "bold" }, 2: { cellWidth: 86 }, 3: { cellWidth: 28 } },
      margin: { left: 14, right: 14 }, alternateRowStyles: { fillColor: [245, 247, 250] } });
    y = doc.lastAutoTable.finalY + 10;
  }
  const minHjem = plan.laget_av === me().epost;   // hjemmeadressen er bare kjent for den som laget ruta
  for (let i = 0; i < D.dager.length; i++) {
    const d = D.dager[i];
    const c = computed[i], s0 = sum[i]; if (!c || !s0) continue;
    if (y > 250) { doc.addPage(); y = 18 }
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...BLUE);
    doc.text(`Dag ${i + 1} · ${dato(d.dato)}`, 14, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(80);
    const startTxt = d.start.type === "fly" ? `Landing ${flyNavn(d.start.flyplass) || d.start.navn} kl. ${d.start.kl}` : d.start.type === "hotell" ? `Fra ${d.start.navn || "hotellet"} kl. ${d.start.kl}` : `Hjemmefra kl. ${d.start.kl}`;
    doc.text(`${startTxt} · ${c.visits} besøk · ${Math.round(c.km)} km · kjøring ${dur(c.driveMin)} · ferdig ${hm(c.end)}`, 14, y + 5);
    const rows = [];
    const st0 = d.start;
    if (st0.type === "fly") {
      const l = flyFor(st0.flyInfo), tr = st0.transport === "taxi" ? "drosje" : "leiebil";
      if (l) {
        // Første flyreise: drosje hjemmefra til flyplassen
        if (FL.indexOf(l) === 0 && minHjem) {
          const h = homeOf(), f = flyplass(l.fra);
          let kj = null; try { kj = f && h && h.lat != null ? await leg([h.lat, h.lon], [f[2], f[3]]) : null } catch (e) { }
          const dep = toMin(l.valgt.dep), paa = dep - FLY_RETUR.taxi, hent = kj ? paa - Math.ceil(kj.min / 5) * 5 : null;
          rows.push([hent != null ? `ca. ${hm(hent)}` : "", "Drosje hjemmefra", `${h.adresse || "Hjemme"}\ntil ${f ? f[1] : l.fra}`, `På flyplassen senest ${hm(paa)}`, kj ? `${dur(kj.min)}, ${Math.round(kj.km)} km` : ""]);
        }
        rows.push([`${l.valgt.dep}–${l.valgt.arr}`, `Fly ${flyNr(l)}`, `${flyNavn(l.fra)} til ${flyNavn(l.til)}${via(l) ? `\nBytte i ${via(l)}` : ""}`, "", ""]);
      }
      rows.push([`${st0.kl}`, `Landing ${st0.navn ? st0.navn.replace(/ lufthavn.*$/i, "") : st0.flyplass}`, st0.navn || "", tr === "drosje" ? "Drosje videre" : "Henter leiebil", ""]);
    } else if (st0.type === "hotell") {
      rows.push([`${st0.kl}`, `Start fra ${st0.navn || "hotellet"}`, st0.adr || "", "", ""]);
    } else if (st0.type === "hjem" && minHjem) {
      rows.push([`${st0.kl}`, "Start hjemmefra", st0.navn || "", "", ""]);
    }
    c.items.forEach(x => {
      if (x.kind === "start") return;
      const L = x.leg;
      const drive = L && L.km >= 0.2 ? `${dur(L.driveMin != null ? L.driveMin : L.min)}, ${Math.round(L.km)} km` : "";
      const ferge = [L && L.ferger && L.ferger.length ? L.ferger.map(f => `Ferge ${f.navn}${f.avgang != null ? " kl. " + hm(f.avgang) : ""}`).join("\n") : "",
        x.veg && x.veg.length && window.KKVeg ? x.veg.filter(m => VEG_VARSEL.includes(m.kat)).map(m => "! " + window.KKVeg.tekst(m)).join("\n") : ""].filter(Boolean).join("\n");
      if (x.kind === "kunde") {
        const st = x.st, cc = x.c || {};
        const status = { avtalt: "Avtalt", utsatt: "Utsatt", avlyst: "Avlyst" }[st.status] || "Planlagt";
        const extra = [st.kontakt ? "Kontakt: " + st.kontakt : "", (st.deltakere || []).length ? "Lindab: " + st.deltakere.map(kollNavn).join(", ") : ""].filter(Boolean).join("\n");
        const nt = window.KKInv && st.uid ? window.KKInv.note(plan.id, st.uid) : null;
        rows.push([x.skip ? "–" : `${hm(x.begin)}–${hm(x.end)}`, `${x.n}  ${cc.n || st.k}` + (nt && nt.tekst ? `\n${nt.tekst}` : ""), [cc.adr, cc.ps].filter(Boolean).join(", "), status + (extra ? "\n" + extra : ""), [drive, ferge].filter(Boolean).join("\n")]);
      } else if (x.kind === "avtale") {
        const nt2 = window.KKInv ? window.KKInv.note(x.st.ruteId || plan.id, x.st.stoppUid || x.st.uid) : null;
        rows.push([`${hm(x.begin)}–${hm(x.end)}`, avtNavn(x.st) + (nt2 && nt2.tekst ? `\n${nt2.tekst}` : ""), (AVT[x.st.kat] || {}).avd ? "Lindab " + AVT[x.st.kat].avd : (x.st.adr || x.st.sted || (AVT[x.st.kat] || {}).l || ""), "", [drive, ferge].filter(Boolean).join("\n")]);
      } else if (x.kind === "lunsj") {
        rows.push([`${hm(x.begin)}–${hm(x.end)}`, x.underveis ? "Lunsj (underveis)" : "Lunsj", "", "", ""]);
      } else if (x.kind === "slutt") {
        rows.push([d.slutt.type === "fly" ? `på flyplassen\n${hm(x.arr)}` : `ank. ${hm(x.arr)}`, d.slutt.type === "hjem" ? "Hjem" : d.slutt.type === "fly" ? (() => { const l = flyFor(d.slutt.flyInfo); return l ? `Fly ${flyNr(l)}\n${flyNavn(l.fra)} ${l.valgt.dep} til ${flyNavn(l.til)} ${l.valgt.arr}${via(l) ? `\nBytte i ${via(l)}` : ""}` : `Fly fra ${d.slutt.navn}${d.slutt.avgang ? "\nAvgang kl. " + d.slutt.avgang : ""}` })() : (d.slutt.type === "hotell" ? `Hotell: ${d.slutt.navn || "ikke valgt"}` : (d.slutt.navn || "Hotell")), d.slutt.adr || "", x.senest != null ? (x.margin < 0 ? `For sent: må være på flyplassen ${hm(x.senest)} (${dur(-x.margin)} for sent)` : `Må være på flyplassen senest ${hm(x.senest)} · margin ${dur(x.margin)}`) : "", [drive, ferge].filter(Boolean).join("\n")]);
      }
    });
    doc.autoTable({
      startY: y + 8, head: [["Tid", "Besøk / avtale", "Adresse", "Status", "Kjøring dit"]], body: rows,
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.8, valign: "top", lineColor: [220, 225, 232], lineWidth: .1 },
      headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 52, fontStyle: "bold" }, 2: { cellWidth: 46 }, 3: { cellWidth: 32 }, 4: { cellWidth: 30 } },
      margin: { left: 14, right: 14 }, alternateRowStyles: { fillColor: [245, 247, 250] }
    });
    y = doc.lastAutoTable.finalY + 10;
  }
  const pages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p++) { doc.setPage(p); doc.setFontSize(8); doc.setTextColor(140); doc.text(`Utskrevet ${new Date().toLocaleString("nb-NO")} · side ${p} av ${pages}`, W - 14, 290, { align: "right" }) }
  doc.save((plan.tittel || "rute").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "_") + ".pdf");
  flash("PDF-en er lastet ned.");
}

/* ---------- av/på ---------- */
async function toggle(force) {
  open = force ?? !open;
  document.body.classList.toggle("planning", open);
  document.dispatchEvent(new Event("kk:view"));
  KK().closeDetail();
  KK().pick = open ? (k => { if (readonly) return false; addStop(k); return true }) : null;
  if (!open) { if (planLayer) planLayer.clearLayers(); if (nearLayer) nearLayer.clearLayers(); if (legendEl) legendEl.hidden = true; clearHotels(); hotelMode = false; setTimeout(() => KK().invalidate(), 0); return }
  if (window.innerWidth <= 760) { $("main").dataset.view = "list" }
  render();
  loadKolleger().then(() => render()).catch(() => { });
  await loadList(true);
  const last = store.get("kk_plan", null);
  if (!plan) {
    if (last && plans.some(p => p.id === last)) await openPlan(last);
    else { plan = newPlan(); plan.laget_av = me().epost; readonly = false; recompute() }
  } else recompute();
  setTimeout(() => KK().invalidate(), 0);
}
document.addEventListener("kk:inv", () => { if (open && plan) recompute() });
document.addEventListener("kk:veg", () => { if (open && plan) recompute() });
document.addEventListener("kk:notat", () => { if (open && plan) render() });
window.KKPlan = { FLYPLASSER, toggle, openPlan, computeDay, recompute: () => { if (open && plan) recompute() }, kollNavn, leg, ferryDeparture, departuresTable, hm, dur, buildIcs, get open() { return open }, get plan() { return plan }, get computed() { return computed } };
})();
