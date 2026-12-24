import { search, type Profile, type Filters, type detail } from './catalog.ts'

type Offer = ReturnType<typeof detail>
function unique(ranked: Offer[], diverse = false) {
  const picked: Offer[] = []
  const names = new Set<string>()
  const cuisines = new Set<string>()
  // Prefer different cuisines in the first row, then fill any gaps at smaller kitchens.
  for (const variety of diverse ? [true, false] : [false]) {
    for (const d of ranked) {
      const name = d.name.split(' (')[0]
      if (names.has(name) || (variety && cuisines.has(d.cuisine))) continue
      names.add(name)
      cuisines.add(d.cuisine)
      picked.push(d)
      if (picked.length === 4) return picked
    }
  }
  return picked
}
const breakfast = /Dosa|Idli|Upma|Paratha|Medu Vada|Sprouts|Fruit Custard/
const snack = /Puri|Roll|Dabeli|Vada Pav|Chaat|Brownie|Jamun/
const meal = /Paneer|Biryani|Noodles|Dosa|Thali|Rice|Dal|Curry|Chole|Chicken/
export function homePicks(p: Profile, context: Filters, date = new Date()) {
  const hour = new Date(date.getTime() + 330 * 60_000).getUTCHours()
  const preferred = hour >= 5 && hour < 11 ? breakfast : hour >= 16 && hour < 19 ? snack : meal
  const offers = search(p, {}, false, context).flatMap((r) => r.dishes)
  const score = (d: Offer) =>
    (preferred.test(d.name) ? 2 : 0) + d.rating - d.eta_minutes / 50 - d.price / 1600
  // Rank a small city catalogue once per home request, not on every keystroke.
  const ranked = offers
    .map((d) => ({ d, score: score(d) }))
    .sort((a, b) => b.score - a.score)
    .map((row) => row.d)
  return {
    recommended: unique(ranked, true),
    fastest: unique(offers.sort((a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating)),
    value: unique(offers.sort((a, b) => a.price - b.price || b.rating - a.rating)),
  }
}
