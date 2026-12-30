const fs = require('node:fs');
const path = require('node:path');

/** Made by scripts/maintenance/generate-inspiration.js. */
const FILE = path.join(__dirname, '../data/inspiration.json');
const PAGE_SIZE = 24;
/** Sites whose pictures and links still work. Godly closed. */
const SITES = ['Dribbble', 'SiteInspire', 'Lapa Ninja', 'Awwwards'];

const plain = (text) => String(text || '').toLowerCase().replace(/[\s-]+/g, '');

let collection;
/** The saved designs, one site after the other, so that the first page shows some of each. */
const load = () => {
  if (collection) return collection;
  const items = JSON.parse(fs.readFileSync(FILE, 'utf-8'));
  const bySite = SITES.map((site) => items.filter((item) => item.source === site));
  const longest = Math.max(...bySite.map((list) => list.length));
  const seen = new Set();
  collection = [];
  for (let index = 0; index < longest; index += 1) {
    for (const list of bySite) {
      const item = list[index];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      const { id, link, image, source, tags = [] } = item;
      const title = item.title.split('\n')[0].trim();
      collection.push({ shown: { id, title, link, image, source }, words: [title, source, ...tags].map(plain) });
    }
  }
  return collection;
};

/** One page of the designs that fit; `more` says whether another page follows. */
const searchDesigns = ({ text, site, page }) => {
  const wanted = plain(text).slice(0, 100);
  const found = load().filter(
    ({ shown, words }) => (!site || shown.source === site) && (!wanted || words.some((word) => word.includes(wanted)))
  );
  const start = (Math.max(Number.parseInt(page, 10) || 1, 1) - 1) * PAGE_SIZE;
  return { items: found.slice(start, start + PAGE_SIZE).map(({ shown }) => shown), more: found.length > start + PAGE_SIZE, total: found.length };
};

module.exports = { SITES, searchDesigns };
