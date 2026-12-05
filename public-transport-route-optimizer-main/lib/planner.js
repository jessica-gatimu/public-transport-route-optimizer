/* Route optimisation: finds itineraries with up to 2 transfers and ranks them by preference.
   routes: [{id, number, operator, time, stops:[stage ids in order], peak, off}] (active routes only) */
const TRANSFER_WAIT_MIN = 10;
const PREFS = ['fastest', 'cheapest', 'transfers'];

function findRoutes(routes, origin, destination, pref, peak) {
  const found = [];
  (function go(cur, legs, seen) {
    for (const r of routes) {
      const i = r.stops.indexOf(cur);
      if (i < 0 || legs.some(l => l.route.id === r.id)) continue;
      r.stops.forEach((sid, j) => {
        if (j === i || seen.has(sid)) return;
        const leg = {
          route: { id: r.id, number: r.number, operator: r.operator },
          from: cur,
          to: sid,
          time: Math.max(5, Math.round(r.time * Math.abs(j - i) / (r.stops.length - 1))),
          fare: Number((peak ? r.peak : r.off) || 0),
        };
        const next = [...legs, leg];
        if (sid === destination) found.push(next);
        else if (next.length < 3) go(sid, next, new Set([...seen, sid]));
      });
    }
  })(origin, [], new Set([origin]));

  const options = found.map(legs => ({
    legs,
    transfers: legs.length - 1,
    time: legs.reduce((a, x) => a + x.time, 0) + (legs.length - 1) * TRANSFER_WAIT_MIN,
    fare: legs.reduce((a, x) => a + x.fare, 0),
  }));
  const cmp = {
    fastest: (a, b) => a.time - b.time || a.fare - b.fare,
    cheapest: (a, b) => a.fare - b.fare || a.time - b.time,
    transfers: (a, b) => a.transfers - b.transfers || a.time - b.time,
  };
  return options.sort(cmp[pref] || cmp.fastest).slice(0, 4);
}

/* Peak hours are 06:00–09:00 and 16:00–20:00 Nairobi time, whatever the server's clock zone. */
function isPeak(date = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Nairobi' }).format(date));
  return (h >= 6 && h < 9) || (h >= 16 && h < 20);
}

module.exports = { findRoutes, isPeak, PREFS };
