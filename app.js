import * as C from './core.js?v=6'
const { MIN, HOUR, DAY } = C, A = window.Astronomy, L = window.L
const $ = s => document.querySelector(s)
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const now = () => C.toNZ(new Date())
const t12 = t => { const d = new Date(t), h = d.getUTCHours(), m = d.getUTCMinutes(); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}` }
const dayName = (t, long) => { const n = (C.dayOf(t) - C.dayOf(now())) / DAY; return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : new Date(t).toLocaleDateString('en-NZ', { timeZone: 'UTC', weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : undefined }) }
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

const START = [
  { id: 'takahoa', name: 'Takahoa Bay', lat: -36.18, lon: 174.38, port: 'takahoa-bay', water: 'harbour', adjust: 0, flood: null, hours: 2 },
  { id: 'mangawhai', name: 'Mangawhai', lat: -36.08, lon: 174.61, port: 'mangawhai-heads', water: 'bar', adjust: 0, flood: null, hours: 0 },
  { id: 'takapuna', name: 'Takapuna', lat: -36.78, lon: 174.79, port: 'auckland', water: 'open', adjust: 0, flood: null, hours: 0 }
]
// Spots saved before trip length existed
const upgrade = s => ({ ...s, hours: s.hours ?? (s.id === 'takahoa' ? 2 : 0) })
let spots = load('spots', START).map(upgrade), cur = load('cur', spots[0]?.id)
let set = { limits: C.LIMITS, am: [6, 11], pm: [13, 18], ...load('settings', {}) }
let ports = [], day = C.dayOf(now()), temp = null
const data = {}, tables = {}
const WATER = { open: 'Open coast', harbour: 'Sheltered harbour', bar: 'Across a bar' }

const json = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status === 429 ? 'The free forecast limit has been reached for today.' : `The forecast service answered with error ${r.status}.`); return r.json() }
const table = id => (tables[id] ??= json(`data/tides/${id}.json`).catch(e => { delete tables[id]; throw e }))

async function forecast(s) {
  const key = `fc:${s.lat},${s.lon},${s.water === 'harbour' ? 'h' : 'o'}`, old = load(key)
  if (old && Date.now() - old.at < 30 * MIN) return old
  const q = `latitude=${s.lat}&longitude=${s.lon}&timezone=Pacific%2FAuckland&forecast_days=7`
  try {
    const [wx, sea, water] = await Promise.all([
      json(`https://api.open-meteo.com/v1/forecast?${q}&wind_speed_unit=kn&hourly=temperature_2m,precipitation,weather_code,visibility,pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m`),
      json(`https://marine-api.open-meteo.com/v1/marine?${q}&hourly=wave_height,wave_period,swell_wave_height,swell_wave_period,sea_surface_temperature`).catch(() => null),
      s.water === 'harbour' ? null : json(`https://api.open-meteo.com/v1/forecast?${q}&wind_speed_unit=kn&cell_selection=sea&hourly=wind_speed_10m,wind_gusts_10m`).catch(() => null)
    ])
    const f = { at: Date.now(), hours: C.stronger(C.joinForecast(wx, sea), water) }
    save(key, f); return f
  } catch (e) { return old ? { ...old, error: e.message } : { at: 0, hours: [], error: e.message } }
}
async function prepare(s) {
  const port = ports.find(p => p.id === s.port) || C.nearestPorts(ports, s.lat, s.lon, 1)[0]
  const [f, tb] = await Promise.all([forecast(s), table(port.ref || port.id).catch(() => ({}))])
  return data[s.id] = { f, port, ev: C.tideEvents(port, tb, +s.adjust || 0), sky: {} }
}
const skyOf = (s, d) => data[s.id].sky[d] ??= C.skyDay(A, s.lat, s.lon, d)
const old = d => Date.now() - d.f.at > 6 * HOUR
const spot = () => spots.find(s => s.id === cur) || (temp?.id === cur ? temp : null) || spots[0]

function trip(s, d, k) {
  const x = data[s.id], [a, b] = set[k], open = d + a * HOUR, to = d + b * HOUR, sky = skyOf(s, d)
  const len = Math.min(s.hours || 0, b - a), hour = Math.floor(now() / HOUR) * HOUR
  const from = Math.min(Math.max(open, hour), Math.max(open, to - (len || 1) * HOUR)) // judge only what is left of today
  const when = `${dayName(d)} ${k === 'am' ? 'morning' : 'afternoon'}`, past = to - (len || 1) * HOUR < hour
  const none = old(x) ? { level: null, why: [x.f.at ? 'the saved forecast is over 6 hours old' : 'no forecast loaded'] } : null
  if (len) {
    const t = C.bestTrip(none ? [] : x.f.hours, x.ev, s, set.limits, sky, from, to, len)
    return { ...t, ...none, k, when, past, len }
  }
  return { ...(none || C.windowCall(x.f.hours, x.ev, s, set.limits, from, to, sky)), from: past ? open : from, to, fish: C.bestFishing(sky, x.ev, from, to), k, when, past, len }
}
const trips = s => Array.from({ length: 7 }, (_, i) => C.dayOf(now()) + i * DAY).flatMap(d => [trip(s, d, 'am'), trip(s, d, 'pm')]).filter(t => !t.past)
const span = t => `${t12(t.from)} to ${t12(t.to)}`
const cls = l => l == null ? 'cx' : 'c' + l
const cap = s => s[0].toUpperCase() + s.slice(1)
const because = t => t.level === 0 ? `Wind to ${Math.round(t.wind)} kn, gusts to ${Math.round(t.gust)}.` : cap(t.why.join(', ')) + '.'

function drawSpots() {
  $('#spots').innerHTML = [...spots, ...(temp ? [temp] : [])].map(s => {
    const t = data[s.id] && trips(s)[0]
    return `<button data-id="${esc(s.id)}" aria-current="${s.id === spot()?.id}"><span class="dot ${t?.level != null ? 'l' + t.level : ''}" title="${t ? C.callName(t.level) : ''}"></span>${esc(s.name)}</button>`
  }).join('')
}
function drawNow() {
  const s = spot(), x = data[s.id], ts = trips(s), t = ts[0], go = ts.find(q => q.level === 0)
  const e = x.ev.find(q => q.t > now()), h = x.f.hours.findLast?.(q => q.t <= now())
  let out = `<h2>${esc(s.name)}</h2><p class="call ${cls(t.level)}">${C.callName(t.level)} ${t.level == null ? '' : 'for ' + t.when.toLowerCase().replace(/^today /, 'this ')}</p>${t.len && t.level != null ? `<p class="lead"><strong>Best ${t.len} hours: ${span(t)}</strong></p>` : ''}<p class="lead">${esc(because(t))}`
  if (t.level !== 0 && t.level != null) out += go ? ` Next go: <strong>${esc(go.when)}${go.len ? `, ${span(go)}` : ''}</strong>.` : ' No go in the next 7 days.'
  out += `</p><p>${h && !old(x) ? `Wind now ${C.compass(h.dir)} ${Math.round(h.wind)} kn, gusts ${Math.round(h.gust)}. ` : ''}${e ? `${e.high ? 'High' : 'Low'} tide at <strong>${t12(e.t)}</strong>${C.dayOf(e.t) > C.dayOf(now()) ? ' tomorrow' : ''}.` : ''}</p>`
  if (x.f.error) out += `<p class="warn">${esc(x.f.error)} ${x.f.at ? `Showing the forecast saved ${t12(C.toNZ(new Date(x.f.at)))}.` : 'Tides and bite times still work.'} <button id="retry">Try again</button></p>`
  if (s.flood == null) out += `<div class="warn"><strong>Wind against tide isn’t in this call yet.</strong> It can make the water much rougher than the forecast. Which way does the incoming tide run here?<select id="askFlood" aria-label="Incoming tide runs towards">${options(DIRS, '')}</select></div>`
  if (s.water === 'bar') out += `<p class="warn"><strong>A go here doesn’t clear the bar.</strong> The call is held at caution on the outgoing tide, near low tide and when swell is up, but it can’t see the bar itself. Look at it before you commit.</p>`
  if (s === temp) out += `<p><button class="main" id="keep">Save this spot</button></p>`
  $('#now').innerHTML = out
}
function drawDays() {
  const s = spot(), x = data[s.id], d0 = C.dayOf(now())
  $('#days').innerHTML = '<div class="strip">' + Array.from({ length: 7 }, (_, i) => {
    const d = d0 + i * DAY, hs = x.f.hours.filter(h => h.t >= d + 6 * HOUR && h.t < d + 18 * HOUR && h.gust != null)
    const worst = [trip(s, d, 'am'), trip(s, d, 'pm')].sort((p, q) => (q.level ?? -1) - (p.level ?? -1))[0]
    const row = k => { const t = trip(s, d, k); return `<span>${t.len && t.level != null ? span(t) : k === 'am' ? 'Morning' : 'Afternoon'}</span><span class="${cls(t.level)}"><b>${C.callName(t.level)}</b></span>` }
    return `<button data-day="${d}" aria-pressed="${d === day}"><b>${dayName(d)}</b>${row('am')}${row('pm')}<span class="small">${esc(worst.level ? worst.why[0] : hs.length ? `gusts to ${Math.round(Math.max(...hs.map(h => h.gust)))} kn` : '')}</span></button>`
  }).join('') + '</div>'
}
function drawDay() {
  const s = spot(), x = data[s.id], sky = skyOf(s, day), ev = x.ev.filter(e => e.t >= day && e.t < day + DAY), bs = C.bites(sky)
  const hs = x.f.hours.filter(h => h.t >= day && h.t < day + DAY && h.wind != null)
  const calm = old(x) || s.hours ? null : C.calmest(hs, x.ev, s, set.limits, sky, now()), harbour = s.water === 'harbour'
  $('#day').innerHTML = `<h2>${dayName(day, true)}</h2><div class="trips">` + ['am', 'pm'].map(k => {
    const t = trip(s, day, k)
    return `<div class="${cls(t.level)}"><h3>${k === 'am' ? 'Morning' : 'Afternoon'}, ${t.len ? `best ${t.len} hours ` : ''}${span(t)}</h3><p class="call">${C.callName(t.level)}</p><p>${esc(because(t))}</p><p>Fishing: <strong>${t.fish.label}</strong>${t.len ? '' : `, best ${span(t.fish)}`}${t.fish.why.length ? ` (${t.fish.why.join(', ')})` : ''}</p></div>`
  }).join('') + `</div><svg id="chart" role="img" aria-label="Tide, wind and bite times through the day"></svg><p id="read"></p>
  <p class="key"><span><i style="background:var(--water)"></i>Tide</span><span><i style="background:var(--ink)"></i>Wind</span><span><i style="background:var(--no)"></i>Gusts</span><span><i style="background:var(--mag)"></i>Bite times (tall is major)</span></p>
  <div class="facts"><div><h3>Tides</h3><ul>${ev.map(e => `<li>${e.high ? 'High' : 'Low'} ${t12(e.t)}${e.h != null ? `, ${e.h.toFixed(1)} m` : ''}</li>`).join('') || '<li>No tide data for this day</li>'}</ul><p class="small">From ${esc(x.port.name)}${s.adjust ? `, adjusted ${s.adjust} min` : ''}</p></div>
  <div><h3>Bite times</h3><ul>${bs.map(b => `<li>${b.major ? '<strong>Major</strong>' : 'Minor'} ${t12(b.from)} to ${t12(b.to)}</li>`).join('')}</ul><p class="small">A traditional guide, not proven</p></div>
  <div><h3>Sun and moon</h3><ul><li>Sunrise ${t12(sky.sunrise)}</li><li>Sunset ${t12(sky.sunset)}</li>${sky.moonrise.map(t => `<li>Moonrise ${t12(t)}</li>`).join('')}${sky.moonset.map(t => `<li>Moonset ${t12(t)}</li>`).join('')}<li>${C.phaseName(sky.phase)}, ${Math.round(sky.lit * 100)}% lit</li></ul></div>
  ${calm ? `<div><h3>Calmest 3 hours</h3><ul><li><strong>${t12(calm.from)} to ${t12(calm.to)}</strong></li><li class="${cls(calm.level)}">${C.callName(calm.level)}</li><li>Gusts to ${Math.round(calm.gust)} kn</li></ul></div>` : ''}</div>` +
  (hs.length ? `<div class="scroll" tabindex="0"><table><thead><tr><th>Time</th><th>Wind</th><th>Gusts</th><th>From</th><th>Waves</th><th>Swell</th><th>Sky</th><th>Rain</th><th>Air</th></tr></thead><tbody>${hs.filter((h, i) => i % 2 === 0).map(h => {
    const c = C.hourCall(h, C.tideAt(x.ev, h.t), s, set.limits), n = (v, f) => v == null ? '–' : f(v)
    return `<tr><td class="${cls(c.level)}"><strong>${t12(h.t)}</strong></td><td>${Math.round(h.wind)} kn</td><td>${n(h.gust, v => Math.round(v) + ' kn')}</td><td>${C.compass(h.dir)}${c.against ? ', against tide' : ''}</td><td>${harbour ? '–' : n(h.wave, v => v.toFixed(1) + ' m')}</td><td>${harbour ? '–' : n(h.swell, v => `${v.toFixed(1)} m at ${Math.round(h.swellP)} s`)}</td><td>${C.sky(h.code)}</td><td>${n(h.rain, v => v ? v.toFixed(1) + ' mm' : '0')}</td><td>${n(h.temp, v => Math.round(v) + '°')}</td></tr>`
  }).join('')}</tbody></table></div>${harbour ? '<p class="small">Wave forecasts are left out here because they don’t work inside harbours.</p>' : ''}` : '')
  chart(s, x, sky, hs, bs)
}
function chart(s, x, sky, hs, bs) {
  const el = $('#chart'); if (!el) return
  const W = el.clientWidth || 700, H = 250, T = 24, B = 26, P = H - T - B, X = t => (t - day) / DAY * W
  const top = Math.max(30, ...hs.map(h => h.gust || 0)), Y = v => T + P * (1 - v / top)
  const pts = []; for (let t = day; t <= day + DAY; t += 15 * MIN) { const a = C.tideAt(x.ev, t); if (a) pts.push([X(t), T + P * (1 - (0.08 + a.level * 0.72))]) }
  const line = k => hs.map((h, i) => `${i ? 'L' : 'M'}${X(h.t).toFixed(1)} ${Y(h[k]).toFixed(1)}`).join('')
  let o = `<rect width="${W}" height="${H}" fill="var(--bg)"/><rect x="${X(sky.sunrise)}" y="${T}" width="${X(sky.sunset) - X(sky.sunrise)}" height="${P}" fill="var(--shoal)"/>`
  if (pts.length) o += `<path d="M${pts[0][0]} ${T + P}L${pts.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L')}L${pts.at(-1)[0]} ${T + P}Z" fill="var(--water)"/>`
  o += bs.map(b => { const a = Math.max(0, X(b.from)), w = Math.min(W, X(b.to)) - a, h = b.major ? 16 : 8; return `<rect x="${a}" y="${T + P - h}" width="${w}" height="${h}" fill="var(--mag)"/>` }).join('')
  for (const v of [10, 20]) o += `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--dim)" stroke-dasharray="2 5"/><text class="d" x="4" y="${Y(v) - 4}">${v} kn</text>`
  if (hs.length) o += `<path d="${line('gust')}" fill="none" stroke="var(--no)" stroke-width="2"/><path d="${line('wind')}" fill="none" stroke="var(--ink)" stroke-width="3"/>`
  let last = -99
  for (const e of x.ev.filter(e => e.t >= day && e.t < day + DAY)) { const px = Math.min(W - 82, Math.max(4, X(e.t) - 38)); if (px - last > 78) { o += `<text x="${px}" y="16">${e.high ? 'High' : 'Low'} ${t12(e.t).replace(' ', '')}</text>`; last = px } }
  for (const h of W < 420 ? [6, 12, 18] : [3, 6, 9, 12, 15, 18, 21]) o += `<text class="d" x="${X(day + h * HOUR)}" y="${H - 8}" text-anchor="middle">${t12(day + h * HOUR)}</text>`
  if (C.dayOf(now()) === day) o += `<line x1="${X(now())}" x2="${X(now())}" y1="${T}" y2="${T + P}" stroke="var(--mag)" stroke-width="2"/>`
  o += `<line id="cur" y1="${T}" y2="${T + P}" stroke="var(--ink)" visibility="hidden"/>`
  el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.style.height = H + 'px'; el.innerHTML = o
  const read = t => {
    const h = hs.reduce((a, b) => !a || Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a, null), a = C.tideAt(x.ev, t)
    $('#read').textContent = [t12(Math.round(t / 15 / MIN) * 15 * MIN), h && `${C.compass(h.dir)} ${Math.round(h.wind)} kn, gusts ${Math.round(h.gust)}`, a && `tide ${a.h != null ? a.h.toFixed(1) + ' m ' : ''}${a.rising ? 'rising' : 'falling'}`].filter(Boolean).join('  ·  ')
  }
  read(C.dayOf(now()) === day ? now() : day + 9 * HOUR)
  el.onpointermove = el.onpointerdown = e => {
    const r = el.getBoundingClientRect(), px = Math.min(W - 1, Math.max(0, e.clientX - r.left)), c = $('#cur')
    c.setAttribute('x1', px); c.setAttribute('x2', px); c.setAttribute('visibility', 'visible'); read(day + px / W * DAY)
  }
}

let map, marks, mapped, moving = null
function drawMap() {
  if (!map) {
    map = L.map('map', { zoomSnap: .5 }).setView([-36.4, 174.6], 8)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map)
    marks = L.layerGroup().addTo(map)
    map.on('click', e => { const p = e.latlng.wrap(); if (moving) { moving = { ...moving, lat: p.lat, lon: p.lng }; drawMap() } else drop(p.lat, p.lng) })
    new ResizeObserver(() => map.invalidateSize()).observe($('#map'))
  }
  marks.clearLayers()
  for (const s of [...spots, ...(temp ? [temp] : [])]) {
    const mv = moving?.id === s.id
    const k = L.marker(mv ? [moving.lat, moving.lon] : [s.lat, s.lon], { title: s.name, alt: s.name, draggable: mv, icon: L.divIcon({ className: 'mk' + (mv ? ' moving' : s.id === cur ? ' sel' : '') }) }).addTo(marks)
    if (mv) k.on('dragend', () => { const p = k.getLatLng().wrap(); moving = { ...moving, lat: p.lat, lon: p.lng } })
    else k.on('click', () => { if (!moving) choose(s.id) })
  }
  const s = spot(); if (s && mapped !== s.id) { if (mapped !== undefined && s !== temp) map.panTo([s.lat, s.lon]); mapped = s.id }
  $('#pin').hidden = !temp && !moving; $('#move').hidden = !!temp || !!moving
  if (moving) { $('#pin').innerHTML = `<p>Drag the pin for <strong>${esc(s.name)}</strong>, or tap the right place on the map.</p><div class="row"><button class="main" id="moveSave">Save position</button><button id="moveStop">Cancel</button></div>`; return }
  if (temp) $('#pin').innerHTML = `<label>Name for this pin<input id="pinName" value="${esc(temp.name)}" maxlength="40"></label><label>Type of water<select id="pinWater">${options(WATER, temp.water)}</select></label><div class="row"><button class="main" id="pinSave">Save spot</button><button id="pinDrop">Remove pin</button></div>`
}
const options = (o, v) => (Array.isArray(o) ? o : Object.entries(o)).map(([k, n]) => `<option value="${esc(k)}"${String(v) === String(k) ? ' selected' : ''}>${esc(n)}</option>`).join('')
function drop(lat, lon) {
  if (!inNZ(lat, lon)) { $('#mapBox .hint').textContent = 'That’s outside the area covered by NZ tide tables.'; return }
  const near = C.nearestPorts(ports, lat, lon, 1)[0]
  $('#mapBox .hint').textContent = `Nearest tide station: ${near.name}, ${Math.round(near.km)} km away.`
  temp = { id: 'pin' + Date.now(), name: 'New pin', lat: +lat.toFixed(3), lon: +lon.toFixed(3), port: near.id, water: 'open', adjust: 0, flood: null, hours: 0 }
  choose(temp.id)
}
function keep(name, water) {
  temp.name = (name || '').trim() || 'New spot'; temp.water = water || temp.water
  spots.push(temp); temp = null; save('spots', spots); save('cur', cur); render()
}

const asFlood = v => v === '' ? null : v === 'none' ? 'none' : +v
const inNZ = (lat, lon) => lat <= -33.5 && lat >= -48 && lon >= 165.5 && lon <= 179.4
function big(on) { $('#mapBox').classList.toggle('full', on); $('#big').textContent = on ? 'Close map' : 'Full screen'; $('#big').setAttribute('aria-pressed', on) }
function startMove() { const s = spot(); moving = { id: s.id, lat: s.lat, lon: s.lon }; map.setView([s.lat, s.lon], Math.max(map.getZoom(), 13)); drawMap() }
function saveMove() {
  const s = spot(); if (!inNZ(moving.lat, moving.lon)) { $('#mapBox .hint').textContent = 'That’s outside the area covered by NZ tide tables.'; return }
  s.lat = +moving.lat.toFixed(4); s.lon = +moving.lon.toFixed(4); moving = null; save('spots', spots)
  $('#mapBox .hint').textContent = `${s.name} moved. Its tide station is still ${ports.find(p => p.id === s.port)?.name || 'the nearest one'}.`
  delete data[s.id]; render()
}

const DIRS = [['', 'Not set'], ...['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'].map((n, i) => [i * 45, n]), ['none', 'No real current here']]
function portWarning(s) {
  const x = data[s.id], near = C.nearestPorts(ports, s.lat, s.lon, 5).filter(p => p.km < 40)
  return Promise.all(near.map(async p => { const e = C.tideEvents(p, await table(p.ref || p.id)).find(e => e.high && e.t > now()); return e?.t })).then(ts => {
    const mine = x.ev.find(e => e.high && e.t > now())?.t
    const d = ts.filter(Boolean).map(t => { const g = Math.abs(t - mine) % (12.42 * HOUR); return Math.min(g, 12.42 * HOUR - g) })
    return Math.max(0, ...d) > 45 * MIN
  }).catch(() => false)
}
function drawSettings() {
  const s = spot(), l = set.limits, near = C.nearestPorts(ports, s.lat, s.lon)
  if (!near.some(p => p.id === s.port)) near.unshift(ports.find(p => p.id === s.port))
  const num = (k, t, step = 1) => `<label>${t}<input type="number" inputmode="decimal" min="0" step="${step}" data-limit="${k}" value="${l[k]}"></label>`
  const hr = (k, i, t) => `<label>${t}<select data-hour="${k}${i}">${options(Object.fromEntries(Array.from({ length: 25 }, (_, h) => [h, t12(h * HOUR)]).slice(k === 'am' ? 3 : 11, k === 'am' ? 14 : 23)), set[k][i])}</select></label>`
  $('#settings').innerHTML = `<h2>${esc(s.name)} settings</h2><div class="form">
  <label>Name<input id="sName" value="${esc(s.name)}" maxlength="40"></label>
  <label>Type of water<select id="sWater">${options(WATER, s.water)}</select></label>
  <label>Tide station<select id="sPort">${options(Object.fromEntries(near.map(p => [p.id, `${p.name}${p.km != null ? `, ${Math.round(p.km)} km` : ''}`])), s.port)}</select></label>
  <label>Shift tide times (minutes)<input id="sAdjust" type="number" step="1" min="-180" max="180" value="${+s.adjust || 0}"></label>
  <label>Trip length<select id="sHours">${options({ 0: 'Whole morning or afternoon', ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(h => [h, `Best ${h} hour${h > 1 ? 's' : ''}`])) }, s.hours)}</select></label>
  <label>Incoming tide runs towards<select id="sFlood">${options(DIRS, s.flood ?? '')}</select></label></div>
  <p class="small">Set the incoming tide direction to include wind against tide in the call.</p><p id="pw" class="warn" hidden>Tide stations near here differ by more than 45 minutes. Check the one chosen is on the same coast or harbour.</p>
  <h2>Boat limits</h2><p class="small">Below the first number is go. Above the second is no-go. In between is caution.</p>
  <div class="form">${num('windGo', 'Wind: caution from (kn)')}${num('windMax', 'Wind: no-go over (kn)')}${num('gustGo', 'Gusts: caution from (kn)')}${num('gustMax', 'Gusts: no-go over (kn)')}${num('waveGo', 'Waves: caution from (m)', .1)}${num('waveMax', 'Waves: no-go over (m)', .1)}</div>
  <h2>Trip times</h2><div class="form">${hr('am', 0, 'Morning from')}${hr('am', 1, 'Morning to')}${hr('pm', 0, 'Afternoon from')}${hr('pm', 1, 'Afternoon to')}</div>
  <div class="row"><button id="share">Copy my spots to another device</button>${spots.length > 1 && s !== temp ? '<button id="del">Delete this spot</button>' : ''}</div><p id="msg" class="small" role="status"></p>`
  portWarning(s).then(w => { if (spot() === s && $('#pw')) $('#pw').hidden = !w })
}

function paint() { drawSpots(); drawNow(); drawDays(); drawDay() }
async function render(full = true) {
  const s = spot(); if (!s) return
  drawSpots(); await prepare(s); if (spot() !== s) return
  paint(); if (full) { drawMap(); drawSettings() }
  Promise.all(spots.filter(q => !data[q.id]).map(prepare)).then(drawSpots)
}
function choose(id) { cur = id; moving = null; if (temp && id !== temp.id) temp = null; if (!temp) save('cur', id); render() }
const pack = () => btoa(unescape(encodeURIComponent(JSON.stringify({ spots, set })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function unpack() {
  const m = location.hash.match(/^#s=(.+)/); if (!m) return
  history.replaceState(null, '', location.pathname)
  try {
    const v = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))))
    const ok = v.spots.filter(s => s && isFinite(s.lat) && isFinite(s.lon) && WATER[s.water]).map(s => ({ id: String(s.id), name: String(s.name).slice(0, 40), lat: +s.lat, lon: +s.lon, port: String(s.port), water: s.water, adjust: +s.adjust || 0, flood: asFlood(s.flood ?? ''), hours: s.hours == null ? undefined : +s.hours || 0 })).map(upgrade)
    spots = [...spots.filter(s => !ok.some(o => o.id === s.id)), ...ok]; save('spots', spots)
  } catch { console.warn('Could not read the spots in that link') }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return
  if (b.dataset.id) choose(b.dataset.id)
  else if (b.dataset.day) { day = +b.dataset.day; const x = $('.strip').scrollLeft; drawDays(); $('.strip').scrollLeft = x; drawDay() }
  else if (b.id === 'toMap') $('#mapBox').scrollIntoView({ block: 'start' })
  else if (b.id === 'toSettings') $('#settings').scrollIntoView({ block: 'start' })
  else if (b.id === 'big') big(!$('#mapBox').classList.contains('full'))
  else if (b.id === 'move') startMove()
  else if (b.id === 'moveSave') saveMove()
  else if (b.id === 'moveStop') { moving = null; drawMap() }
  else if (b.id === 'retry') render(false)
  else if (b.id === 'keep') { $('#mapBox').scrollIntoView(); $('#pinName')?.select() }
  else if (b.id === 'pinSave') keep($('#pinName').value === 'New pin' ? '' : $('#pinName').value, $('#pinWater').value)
  else if (b.id === 'pinDrop') choose(spots[0].id)
  else if (b.id === 'del') { if (b.dataset.sure) { spots = spots.filter(s => s.id !== cur); save('spots', spots); choose(spots[0].id) } else { b.dataset.sure = 1; b.textContent = 'Tap again to delete' } }
  else if (b.id === 'share') {
    const u = `${location.origin}${location.pathname}#s=${pack()}`
    try { await navigator.clipboard.writeText(u); $('#msg').textContent = 'Link copied. Open it on your other device to add your spots there.' } catch { $('#msg').textContent = u }
  }
})
$('#now').addEventListener('change', e => { if (e.target.id !== 'askFlood') return; const s = spot(); s.flood = asFlood(e.target.value); if (s !== temp) save('spots', spots); paint(); drawSettings() })
$('#settings').addEventListener('change', e => {
  const t = e.target, s = spot()
  if (t.dataset.limit) { const v = parseFloat(t.value); if (!(v >= 0)) { t.value = set.limits[t.dataset.limit]; return } set.limits = { ...set.limits, [t.dataset.limit]: v }; const k = t.dataset.limit.slice(0, 4); if (set.limits[k + 'Go'] > set.limits[k + 'Max']) { set.limits[k + (t.dataset.limit.endsWith('Go') ? 'Max' : 'Go')] = v; drawSettings() } }
  else if (t.dataset.hour) { const k = t.dataset.hour.slice(0, 2), i = +t.dataset.hour[2], w = [...set[k]]; w[i] = +t.value; if (w[1] <= w[0]) w[1 - i] = i ? w[1] - 1 : w[0] + 1; set[k] = w; drawSettings() }
  else {
    s.name = $('#sName').value.trim() || s.name; s.water = $('#sWater').value; s.port = $('#sPort').value
    s.adjust = Math.max(-180, Math.min(180, parseInt($('#sAdjust').value) || 0)); s.flood = asFlood($('#sFlood').value); s.hours = +$('#sHours').value
    if (s !== temp) save('spots', spots); render(); return
  }
  save('settings', set); paint()
})
addEventListener('keydown', e => { if (e.key === 'Escape') big(false) })
let w = innerWidth
addEventListener('resize', () => { if (innerWidth !== w && data[spot()?.id]) { w = innerWidth; drawDay() } })
document.addEventListener('visibilitychange', () => { if (!document.hidden && ports.length) { if (day < C.dayOf(now())) day = C.dayOf(now()); for (const s of spots) if (s !== spot()) delete data[s.id]; render(false) } })

unpack()
json('data/ports.json').then(p => { ports = p; return render() }).catch(e => { $('#now').innerHTML = `<p class="warn">The app couldn’t start: ${esc(e.message)} Check your connection and reload.</p>` })
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js')
