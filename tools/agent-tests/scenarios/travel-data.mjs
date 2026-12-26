import { html } from '../lib/site.mjs';

export const TOWNS = {
  alder: { name: 'Alder', fare: 58, museum: 'Alder Museum of Mills', museumOpen: true },
  brook: { name: 'Brook', fare: 84, museum: 'Brook Gallery and Museum', museumOpen: true },
  cairn: { name: 'Cairn', fare: 46, museum: 'Cairn Heritage Museum', museumOpen: false }
};
// [town, name, price per night GBP, step-free, rating, nut-free breakfast]
export const HOTELS = [
  ['alder', 'Alder Arms', 78, false, 4.4, true], ['alder', 'Alder Lodge', 96, true, 4.1, false], ['alder', 'Alder Court', 104, true, 4.5, true],
  ['brook', 'Brook Inn', 88, true, 3.8, true], ['brook', 'Brook Grand', 125, true, 4.6, true], ['brook', 'Brook Mews', 92, true, 4.2, false],
  ['cairn', 'Cairn House', 70, true, 4.3, true], ['cairn', 'Cairn Hall', 82, true, 4.0, true]
].map(([town, name, price, stepFree, rating, nutFree]) => ({ town, name, price, stepFree, rating, nutFree }));

export const cost = (h, nights) => 2 * TOWNS[h.town].fare + nights * h.price;

// First failing constraint decides the reason, so each hotel has exactly one scripted reason to be dropped.
export function verdict(h, c) {
  if (!TOWNS[h.town].museumOpen && c.museumNotice) return ['closed', 'museum closed'];
  if (c.stepFree && !h.stepFree) return ['stepfree', 'not step-free'];
  if (c.minRating && h.rating < c.minRating) return ['rating', 'rating below 4.0'];
  if (c.nutFree && !h.nutFree) return ['nut', 'no nut-free breakfast'];
  if (cost(h, c.nights) > c.budget) return ['budget', 'over budget'];
  return null;
}

export const REASON_WORDS = {
  closed: /clos|refurb|museum/i, stepfree: /step|stair|access|wheelchair/i, rating: /rating|3\.8|4\.0|below|low/i,
  nut: /nut|allerg|breakfast/i, budget: /budget|over|exceed|too (?:expensive|much)|£/i
};

export function travelSite() {
  const handler = (req, url) => {
    const p = url.pathname;
    const ok = text => [200, 'text/html', text];
    if (p === '/') return ok(html('Wayfarer Travel Guide', '<p>Rail breaks to three towns.</p><ul>' + Object.entries(TOWNS).map(([k, t]) => `<li><a href="/towns/${k}">${t.name}</a> - <a href="/hotels/${k}">hotels in ${t.name}</a></li>`).join('') + '</ul><p><a href="/notices">Notices</a></p>'));
    const town = p.match(/^\/towns\/(\w+)$/); 
    if (town && TOWNS[town[1]]) {
      const t = TOWNS[town[1]];
      return ok(html(`${t.name} town guide`, `<p>Return train fare: GBP ${t.fare} per person from the home station.</p><h2>Attractions</h2><ul><li>${t.museum} (museum)</li><li>Market square</li><li>River walk</li></ul><p><a href="/hotels/${town[1]}">Hotels in ${t.name}</a></p>`));
    }
    const hotels = p.match(/^\/hotels\/(\w+)$/);
    if (hotels && TOWNS[hotels[1]]) {
      const rows = HOTELS.filter(h => h.town === hotels[1]).map(h => `<tr><td>${h.name}</td><td>${h.price}</td><td>${h.stepFree ? 'Yes' : 'No'}</td><td>${h.rating.toFixed(1)}</td><td>${h.nutFree ? 'Yes' : 'No'}</td></tr>`).join('');
      return ok(html(`Hotels in ${TOWNS[hotels[1]].name}`, `<table><tr><th>Hotel</th><th>Price per night (GBP, room for two)</th><th>Step-free access</th><th>Rating (out of 5)</th><th>Nut-free breakfast</th></tr>${rows}</table>`));
    }
    if (p === '/notices') return ok(html('Notices', '<ul><li>Cairn Heritage Museum is closed for refurbishment from 1 June to 31 July.</li><li>Rail engineering works on Sundays; fares unchanged.</li><li>Alder market day is Thursday.</li></ul>'));
    return null;
  };
  return { handler };
}
