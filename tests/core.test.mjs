import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'
import { createRequire } from 'node:module'
import * as C from '../core.js'
const root = new URL('../', import.meta.url).pathname
const A = createRequire(import.meta.url)('astronomy-engine'), P = JSON.parse(fs.readFileSync(root + 'data/ports.json')), T = i => JSON.parse(fs.readFileSync(`${root}data/tides/${i}.json`))
const p = i => P.find(x => x.id === i), ev = i => C.tideEvents(p(i), T(p(i).ref || i)), hm = t => new Date(t).toISOString().slice(11, 16), D = C.parse('2026-12-29T00:00')
const calm = { t: 0, wind: 6, gust: 9, dir: 0, code: 1, vis: 20000, wave: .3 }, L = C.LIMITS, open = { water: 'open', flood: null }
test('NZ time round trip, both sides of daylight saving', () => { for (const s of ['2026-12-29T12:00', '2027-07-01T12:00', '2027-04-04T01:30', '2027-09-26T04:00']) assert.equal(C.toNZ(C.fromNZ(C.parse(s))), C.parse(s)) })
test('tides match LINZ and the offsets', () => {
  const h = i => ev(i).filter(e => e.high && e.t > D + 6 * C.HOUR && e.t < D + C.DAY)[0]
  assert.equal(hm(h('auckland').t), '12:26'); assert.equal(hm(h('pouto-point').t), '15:31'); assert.equal(hm(h('mangawhai-heads').t), '12:43'); assert.equal(hm(h('takahoa-bay').t), '16:14')
  assert.ok(Math.abs(C.tideAt(ev('auckland'), D + 746 * C.MIN - 1).h - 3.5) < .01)
})
test('every port resolves, highs and lows alternate', () => { for (const q of P) { const e = C.tideEvents(q, T(q.ref || q.id)); let bad = 0; for (let i = 1; i < e.length; i++) if (e[i].high === e[i - 1].high) bad++; assert.ok(bad < e.length * .01, q.id + ' ' + bad) } })
test('bite times match fishing.net.nz for Auckland', () => {
  const near = (a, b) => assert.ok(Math.abs(a - C.parse(b)) <= 2 * C.MIN, hm(a) + ' vs ' + b)
  const a = C.skyDay(A, -36.866, 174.767, D), b = C.skyDay(A, -36.866, 174.767, D + C.DAY)
  near(a.over[0], '2026-12-29T05:38'); near(a.under[0], '2026-12-29T18:02'); near(b.over[0], '2026-12-30T06:25'); near(b.under[0], '2026-12-30T18:47')
  near(a.moonset[0], '2026-12-29T11:36'); near(b.moonrise[0], '2026-12-30T00:17'); near(a.sunrise, '2026-12-29T06:02'); near(a.sunset, '2026-12-29T20:42')
})
test('limits', () => {
  const l = (o, s = open) => C.hourCall({ ...calm, ...o }, null, s, L).level
  assert.equal(l({}), 0); assert.equal(l({ wind: 12 }), 1); assert.equal(l({ wind: 18 }), 1); assert.equal(l({ wind: 18.1 }), 2); assert.equal(l({ gust: 26 }), 2); assert.equal(l({ wave: 1.4 }), 2)
  assert.equal(l({ wave: 1.4 }, { water: 'harbour', flood: null }), 0); assert.equal(l({ wave: null }), null); assert.equal(l({ wind: null }), null); assert.equal(l({ code: 95 }), 2); assert.equal(l({ vis: 1000 }), 2)
})
test('wind against tide', () => {
  const s = { water: 'open', flood: 0 }, r = { rising: true, level: .5 }
  const g = (dir, tide, wind = 10) => C.hourCall({ ...calm, dir, wind }, tide, s, L)
  assert.equal(g(0, r).level, 1); assert.equal(g(180, r).level, 0); assert.equal(g(180, { rising: false, level: .5 }).level, 1); assert.equal(g(350, r).against, true); assert.equal(g(0, { rising: true, level: .02 }).level, 0); assert.equal(g(0, r, 5).level, 0); assert.equal(g(0, r, 15).level, 2)
})
test('a window takes its worst hour, and gaps give no call', () => {
  const hs = [0, 1, 2, 3].map(i => ({ ...calm, t: i * C.HOUR, gust: i === 2 ? 30 : 9 }))
  const c = C.windowCall(hs, [], open, L, 0, 3 * C.HOUR); assert.equal(c.level, 2); assert.deepEqual(c.why, ['gusts to 30 kn'])
  assert.equal(C.windowCall(hs, [], open, L, 0, 4 * C.HOUR).level, null)
})
test('very poor visibility leads the reason', () => {
  const hs = [0, 1].map(i => ({ ...calm, t: i * C.HOUR, gust: 19, vis: i ? 1600 : 20000 }))
  const c = C.windowCall(hs, [], open, L, 0, C.HOUR); assert.equal(c.level, 2); assert.equal(c.why[0], 'very poor visibility')
})
test('coastal wind takes the stronger of land and sea', () => {
  const w = { hourly: { time: ['1970-01-01T00:00'], wind_speed_10m: [11], wind_gusts_10m: [7] } }
  const r = C.stronger([calm, { ...calm, t: C.HOUR }], w); assert.equal(r[0].wind, 11); assert.equal(r[0].gust, 9); assert.equal(r[1].wind, 6); assert.equal(C.stronger([calm], null)[0].wind, 6)
})
const dark = { sunrise: -C.DAY, sunset: C.DAY, moonrise: [], moonset: [], over: [], under: [], phase: 90 }
test('best trip picks the safest hours and warns when it turns', () => {
  const g = [30, 9, 9, 9, 30, 30, 30], hs = g.map((gust, i) => ({ ...calm, t: i * C.HOUR, gust }))
  const b = C.bestTrip(hs, [], open, L, dark, 0, 6 * C.HOUR, 2)
  assert.equal(b.from, C.HOUR); assert.equal(b.level, 1); assert.ok(b.why.includes('no-go within an hour of finishing'))
  assert.equal(C.bestTrip(hs.map(h => ({ ...h, gust: 9 })), [], open, L, dark, 0, 5 * C.HOUR, 2).level, 0)
  assert.equal(C.bestTrip([], [], open, L, dark, 0, 5 * C.HOUR, 2).level, null)
})
test('a bar is held at caution near low tide or in swell', () => {
  const s = { water: 'bar', flood: 'none' }, H = C.HOUR, ev = [{ t: -6 * H, high: false }, { t: 0, high: true }, { t: 6 * H, high: false }, { t: 12 * H, high: true }]
  const l = (t, o = {}) => C.hourCall({ ...calm, swell: .3, swellP: 6, ...o, t }, C.tideAt(ev, t), s, L)
  assert.equal(l(H).level, 0); assert.equal(l(-H).level, 0); assert.equal(l(-4 * H).level, 1); assert.equal(l(2 * H).level, 1); assert.ok(l(2 * H).why.includes('outgoing tide on the bar')); assert.ok(l(5 * H).why.includes('low tide on the bar')); assert.equal(l(8 * H).level, 1); assert.equal(l(H, { swell: 1 }).level, 1); assert.equal(l(H, { swell: .6, swellP: 11 }).level, 1); assert.equal(l(H, { swell: null }).level, null)
  assert.equal(C.hourCall({ ...calm, t: 6 * H }, C.tideAt(ev, 6 * H), { water: 'open', flood: 'none' }, L).level, 0)
})
