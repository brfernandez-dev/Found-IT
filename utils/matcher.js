// utils/matcher.js - scoring logic ng auto-match (walang database dito).
//   Category - REQUIRED, dapat pareho (30 pts)
//   Keywords - parehong salita sa title/description (hanggang 40 pts)
//   Location - parehong salita sa lugar (20 pts)
//   Petsa    - gaano kalapit ang dalawang report (hanggang 10 pts)

const MIN_SCORE = 50;        // Ibaba = mas maraming match, itaas = mas mahigpit
const MAX_DAYS_APART = 30;

const POINTS = {
  category: 30,
  keywordEach: 10,
  keywordMax: 40,
  titleBonus: 5,
  location: 20,
};

const STOPWORDS = new Set((
  "the and for with was were this that these those from have has had not but are you your his her its our their " +
  "found lost item items near inside outside about around some any very one two " +
  "ang ng sa na at ay ko mo niya namin natin ninyo nila mga yung yong iyong ito iyan iyon dito diyan doon " +
  "may mayroon wala walang nawala nawalan nakita nakuha naiwan nahanap hanap hinahanap nalaglag " +
  "ako ikaw siya kami tayo kayo sila po opo din rin lang lamang pa naman daw raw kung kapag para " +
  "building room area malapit sa tabi harap likod loob labas"
).split(/\s+/));

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stem(word) {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function tokens(text) {
  const out = new Set();
  for (const raw of normalize(text).split(" ")) {
    if (!raw) continue;
    const isModel = /\d/.test(raw); // pinapayagan ang "13", "s23"
    if (!isModel && raw.length < 3) continue;
    if (STOPWORDS.has(raw)) continue;
    out.add(stem(raw));
  }
  return out;
}

function intersect(a, b) {
  const shared = [];
  for (const word of a) if (b.has(word)) shared.push(word);
  return shared;
}

function toDay(value) {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : Math.floor(d.getTime() / 86400000);
}

function daysApart(a, b) {
  const x = toDay(a);
  const y = toDay(b);
  return x === null || y === null ? null : Math.abs(x - y);
}

function dateScore(days) {
  if (days === null) return 0;
  if (days <= 3) return 10;
  if (days <= 14) return 6;
  if (days <= MAX_DAYS_APART) return 3;
  return 0;
}

// lost / found = { title, description, category, location, date }
function scoreMatch(lost, found) {
  const reasons = [];

  if (!lost.category || lost.category !== found.category) {
    return { score: 0, isMatch: false, shared: [], reasons: ["Magkaiba ang category."] };
  }

  const days = daysApart(lost.date, found.date);
  if (days !== null && days > MAX_DAYS_APART) {
    return { score: 0, isMatch: false, shared: [], reasons: ["Masyadong malayo ang petsa."] };
  }

  let score = POINTS.category;
  reasons.push("Pareho ang category (" + found.category + ").");

  // Hindi binibilang ang mismong pangalan ng category (hal. "wallet" sa Wallet).
  const categoryWords = tokens(found.category);
  const withoutCategory = (set) => new Set([...set].filter((w) => !categoryWords.has(w)));
  const lostTitle = withoutCategory(tokens(lost.title));
  const foundTitle = withoutCategory(tokens(found.title));
  const lostAll = new Set([...lostTitle, ...withoutCategory(tokens(lost.description))]);
  const foundAll = new Set([...foundTitle, ...withoutCategory(tokens(found.description))]);
  const shared = intersect(lostAll, foundAll);

  let keywordPoints = Math.min(POINTS.keywordMax, shared.length * POINTS.keywordEach);
  if (intersect(lostTitle, foundTitle).length > 0) {
    keywordPoints = Math.min(POINTS.keywordMax, keywordPoints + POINTS.titleBonus);
  }
  score += keywordPoints;
  if (shared.length) reasons.push("Parehong salita: " + shared.slice(0, 5).join(", ") + ".");

  const sharedLoc = intersect(tokens(lost.location), tokens(found.location));
  if (sharedLoc.length) {
    score += POINTS.location;
    reasons.push("Magkalapit o pareho ang lugar (" + sharedLoc.slice(0, 3).join(", ") + ").");
  }

  const dPts = dateScore(days);
  score += dPts;
  if (dPts) reasons.push("Magkalapit ang petsa" + (days !== null ? " (" + days + " araw)" : "") + ".");

  score = Math.min(100, score);

  return {
    score,
    isMatch: shared.length > 0 && score >= MIN_SCORE,
    shared,
    reasons,
  };
}

module.exports = { scoreMatch, tokens, MIN_SCORE, MAX_DAYS_APART };