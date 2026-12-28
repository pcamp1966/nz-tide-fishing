// Every time in the app is NZ clock time held as if it were UTC (ms), so tide tables,
// forecasts and moon times line up without any time zone maths.
export const MIN = 6e4, HOUR = 36e5, DAY = 864e5
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const toNZ = d => {
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}
export const fromNZ = t => {
  let u = t - 12 * HOUR
  for (let i = 0; i < 2; i++) u += t - toNZ(new Date(u))
  return new Date(u)
}
export const dayOf = t => Math.floor(t / DAY) * DAY
export const iso = t => new Date(t).toISOString().slice(0, 10)
export const parse = s => Date.parse(s + (s.length === 16 ? ':00Z' : 'Z'))
export const km = (a, b, c, d) => {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(x))
}

export const nearestPorts = (ports, lat, lon, n = 8) =>
  ports.map(p => ({ ...p, km: km(lat, lon, p.lat, p.lon) })).sort((a, b) => a.km - b.km).slice(0, n)

export function tideEvents(port, table, adjust = 0) {
  const e = Object.keys(table).sort().flatMap(d => table[d].map(([t, h]) => ({ t: parse(d + 'T' + t), h })))
  return e.map((x, i) => {
    const o = e[i + 1] || e[i - 1], high = x.h > o.h
    if (!port.ref) return { t: x.t + adjust * MIN, h: x.h, high }
    const h = port.ratio ? (x.h - port.refMsl) * port.ratio + port.msl : null
    return { t: x.t + (high ? port.hw : port.lw) * MIN + adjust * MIN, h, high }
  }).sort((a, b) => a.t - b.t)
}
// Level from 0 (low) to 1 (high) works even where LINZ gives no heights.
export function tideAt(ev, t) {
  const i = ev.findIndex(e => e.t > t)
  if (i < 1) return null
  const a = ev[i - 1], b = ev[i], f = (1 - Math.cos(Math.PI * (t - a.t) / (b.t - a.t))) / 2
  return { h: a.h == null ? null : a.h + (b.h - a.h) * f, level: a.high ? 1 - f : f, rising: b.high, prev: a, next: b }
}

export function skyDay(A, lat, lon, day) {
  const obs = new A.Observer(lat, lon, 0), start = fromNZ(day), end = fromNZ(day + DAY)
  const all = (find, body) => {
    const out = []; let s = start
    for (let i = 0; i < 3; i++) {
      const r = find(body, s); if (!r) break
      const d = r.date || r.time.date; if (d >= end) break
      out.push(toNZ(d)); s = new Date(+d + 10 * MIN)
    }
    return out
  }
  const rs = dir => (b, s) => A.SearchRiseSet(b, obs, dir, s, 2)
  const hour = h => (b, s) => A.SearchHourAngle(b, obs, h, s)
  const noon = fromNZ(day + DAY / 2)
  return {
    sunrise: all(rs(1), 'Sun')[0], sunset: all(rs(-1), 'Sun')[0],
    moonrise: all(rs(1), 'Moon'), moonset: all(rs(-1), 'Moon'),
    over: all(hour(0), 'Moon'), under: all(hour(12), 'Moon'),
    phase: A.MoonPhase(noon), lit: A.Illumination('Moon', noon).phase_fraction
  }
}
export const phaseName = p => ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][Math.round(p / 45) % 8]
export const bites = s => [
  ...[...s.over, ...s.under].map(t => ({ major: true, t, from: t - HOUR, to: t + HOUR })),
  ...[...s.moonrise, ...s.moonset].map(t => ({ major: false, t, from: t - HOUR / 2, to: t + HOUR / 2 }))
].sort((a, b) => a.t - b.t)

// How long two spans overlap. A bite counts only if at least half an hour of it falls in the trip.
const shared = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c))
export function fishScore(sky, ev, from, to) {
  const why = [], half = HOUR / 2; let n = 0
  const b = bites(sky).filter(x => shared(x.from, x.to, from, to) >= half)
  if (b.some(x => x.major)) { n += 2; why.push('major bite') } else if (b.length) { n += 1; why.push('minor bite') }
  const toPhase = Math.min(sky.phase % 180, 180 - sky.phase % 180)
  if (toPhase < 30) { n++; why.push(sky.phase > 90 && sky.phase < 270 ? 'near full moon' : 'near new moon') }
  if ([sky.sunrise, sky.sunset].some(t => t && shared(t - HOUR, t + HOUR, from, to) >= half)) { n++; why.push('dawn or dusk') }
  if (ev.some(e => e.t > from && e.t < to)) { n++; why.push('tide change') }
  return { n, label: ['Poor', 'Poor', 'Fair', 'Fair', 'Good', 'Excellent'][n], why }
}
export function bestFishing(sky, ev, from, to, len = 2) {
  let best = null
  for (let t = from; t + len * HOUR <= to; t += HOUR) { const f = fishScore(sky, ev, t, t + len * HOUR); if (!best || f.n > best.n) best = { ...f, from: t, to: t + len * HOUR } }
  return best || { ...fishScore(sky, ev, from, to), from, to }
}

export const LIMITS = { windGo: 12, windMax: 18, gustGo: 18, gustMax: 25, waveGo: 0.8, waveMax: 1.3 }
// Starting numbers for bars, a judgement and not an official standard.
export const BAR = { lowHours: 2, slackHours: 1, swell: 1, longSwell: 0.5, longPeriod: 10 }
const NAMES = ['Go', 'Caution', 'No-go']
export const callName = l => l == null ? 'No call' : NAMES[l]

// spot.water: 'open' | 'harbour' | 'bar'. spot.flood: bearing the incoming tide runs towards,
// 'none' where there is no real stream, or null when not known yet.
export function hourCall(h, tide, spot, L) {
  if ([h.wind, h.gust, h.code].some(v => v == null) || h.vis === undefined) return { level: null, why: ['wind data missing'] }
  if (spot.water !== 'harbour' && h.wave == null) return { level: null, why: ['wave data missing'] }
  const why = []; let level = 0
  const rate = (v, go, max, text) => { const l = v > max ? 2 : v >= go ? 1 : 0; if (l) why.push({ l, text }); level = Math.max(level, l) }
  rate(h.wind, L.windGo, L.windMax, `wind ${Math.round(h.wind)} kn`)
  rate(h.gust, L.gustGo, L.gustMax, `gusts ${Math.round(h.gust)} kn`)
  if (spot.water !== 'harbour') rate(h.wave, L.waveGo, L.waveMax, `waves ${h.wave.toFixed(1)} m`)
  if (h.vis != null) { const nm = h.vis / 1852; const l = nm < 1 ? 2 : nm < 3 ? 1 : 0; if (l) { why.push({ l, text: l > 1 ? 'very poor visibility' : 'poor visibility' }); level = Math.max(level, l) } }
  if (h.code >= 95) { why.push({ l: 2, text: 'thunderstorms' }); level = 2 }
  if (spot.water === 'bar') {
    if (!tide || h.swell == null) return { level: null, why: ['tide or swell data missing for the bar'] }
    const bar = [] // Maritime NZ: aim to cross at high water and avoid the outgoing tide
    if (tide.rising ? h.t - tide.prev.t <= BAR.lowHours * HOUR : tide.next.t - h.t <= BAR.lowHours * HOUR) bar.push('low tide on the bar')
    else if (!tide.rising && h.t - tide.prev.t > BAR.slackHours * HOUR) bar.push('outgoing tide on the bar')
    if (h.swell >= BAR.swell || (h.swell >= BAR.longSwell && h.swellP >= BAR.longPeriod)) bar.push('swell on the bar')
    for (const text of bar) { why.push({ l: 1, text }); level = Math.max(level, 1) }
  }
  let against = null
  if (typeof spot.flood === 'number' && tide) {
    const stream = tide.rising ? spot.flood : (spot.flood + 180) % 360
    const diff = Math.abs(((h.dir - stream) % 360 + 540) % 360 - 180) // wind blows FROM dir, so 0 = head on
    const running = tide.level > 0.07 && tide.level < 0.93
    against = running && diff <= 45
    if (against && h.wind >= 8) { level = Math.min(2, level + 1); why.push({ l: level, text: 'wind against tide' }) }
  }
  return { level, why: why.sort((a, b) => b.l - a.l).map(w => w.text), against }
}

export function windowCall(hours, ev, spot, L, from, to, sky) {
  const hs = hours.filter(h => h.t >= from && h.t <= to) // both ends count: you still have to get home
  if (hs.length < Math.round((to - from) / HOUR) + 1) return { level: null, why: ['forecast missing'] }
  const cs = hs.map(h => hourCall(h, tideAt(ev, h.t), spot, L))
  const none = cs.find(c => c.level == null)
  if (none) return none
  let level = Math.max(...cs.map(c => c.level)); const why = []
  const max = k => Math.max(...hs.map(h => h[k] ?? 0)), text = new Set(cs.filter(c => c.level === level).flatMap(c => c.why.map(w => w.split(' ')[0])))
  if (level) {
    const at = w => cs.some(c => c.level === level && c.why[0] === w)
    for (const w of ['thunderstorms', 'very poor visibility']) if (at(w)) why.push(w)
    if (text.has('gusts')) why.push(`gusts to ${Math.round(max('gust'))} kn`)
    if (text.has('wind') && cs.some(c => c.why.some(w => /^wind \d/.test(w)))) why.push(`wind to ${Math.round(max('wind'))} kn`)
    if (text.has('waves')) why.push(`waves to ${max('wave').toFixed(1)} m`)
    for (const w of ['wind against tide', 'low tide on the bar', 'outgoing tide on the bar', 'swell on the bar', 'thunderstorms', 'very poor visibility', 'poor visibility']) if (!why.includes(w) && cs.some(c => c.why.includes(w))) why.push(w)
  }
  if (sky && (from < sky.sunrise - HOUR / 2 || to > sky.sunset)) { level = Math.max(level, 1); why.push('part of it is in the dark') }
  return { level, why, wind: max('wind'), gust: max('gust'), wave: max('wave') }
}

// Best trip of a set length inside a morning or afternoon: safest first, then best fishing, then lightest gusts.
export function bestTrip(hours, ev, spot, L, sky, from, to, len) {
  let best = null
  for (let t = from; t + len * HOUR <= to; t += HOUR) {
    const end = t + len * HOUR, c = windowCall(hours, ev, spot, L, t, end, sky)
    if (c.level == null) { best ??= { ...c, from: t, to: end, fish: fishScore(sky, ev, t, end), s: Infinity }; continue }
    const next = hours.find(h => h.t === end + HOUR), after = next ? hourCall(next, tideAt(ev, next.t), spot, L).level : null
    if (after === 2 && c.level < 2) { c.level = 1; c.why = [...c.why, 'no-go within an hour of finishing'] }
    const fish = fishScore(sky, ev, t, end), s = c.level * 1000 - fish.n * 50 + c.gust
    if (!best || s < best.s) best = { ...c, from: t, to: end, fish, s }
  }
  return best
}

export function calmest(hours, ev, spot, L, sky, now, len = 3) {
  let best = null
  for (let t = Math.max(Math.ceil(sky.sunrise / HOUR) * HOUR, Math.ceil(now / HOUR) * HOUR); t + len * HOUR <= sky.sunset; t += HOUR) {
    const c = windowCall(hours, ev, spot, L, t, t + len * HOUR)
    if (c.level == null) continue
    const s = c.level * 1000 + c.gust + (spot.water === 'harbour' ? 0 : c.wave * 10)
    if (!best || s < best.s) best = { s, from: t, to: t + len * HOUR, ...c }
  }
  return best
}

export function joinForecast(wx, sea) {
  const m = {}; (sea?.hourly?.time || []).forEach((t, i) => { m[t] = i })
  const w = wx.hourly, s = sea?.hourly || {}
  return w.time.map((t, i) => {
    const j = m[t]
    return {
      t: parse(t), wind: w.wind_speed_10m[i], gust: w.wind_gusts_10m[i], dir: w.wind_direction_10m[i],
      temp: w.temperature_2m[i], rain: w.precipitation[i], code: w.weather_code[i], vis: w.visibility?.[i] ?? null, press: w.pressure_msl?.[i],
      wave: s.wave_height?.[j] ?? null, period: s.wave_period?.[j] ?? null, swell: s.swell_wave_height?.[j] ?? null, swellP: s.swell_wave_period?.[j] ?? null, sst: s.sea_surface_temperature?.[j] ?? null
    }
  })
}
// Near the coast the land and sea grid squares can disagree, so keep the stronger wind of the two.
export function stronger(hours, water) {
  const at = {}; (water?.hourly?.time || []).forEach((t, i) => { at[parse(t)] = i })
  const top = (a, b) => a == null ? null : Math.max(a, b ?? a)
  return hours.map(h => { const i = at[h.t]; return i == null ? h : { ...h, wind: top(h.wind, water.hourly.wind_speed_10m[i]), gust: top(h.gust, water.hourly.wind_gusts_10m[i]) } })
}
export const compass = d => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8]
export const sky = c => c == null ? '' : c >= 95 ? 'Thunder' : c >= 80 ? 'Showers' : c >= 71 && c <= 77 ? 'Snow' : c >= 61 ? 'Rain' : c >= 51 ? 'Drizzle' : c >= 45 ? 'Fog' : c === 3 ? 'Overcast' : c === 2 ? 'Part cloud' : c === 1 ? 'Mostly fine' : 'Fine'
