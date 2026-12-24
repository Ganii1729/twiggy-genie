import type { Dish } from './api'

// Keep portion suffixes in the key. A combo has its own photo, even at the same restaurant.
export function dishPhotoPath(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '')
  return '/dishes/' + key + '.webp'
}
export const sortLabels = {
  recommended: 'Recommended',
  fastest: 'Fastest',
  value: 'Lowest price',
  rating: 'Top rated',
}
export type Sort = keyof typeof sortLabels
const value = (a: Dish, b: Dish) => a.price - b.price || a.eta_minutes - b.eta_minutes
const compare = {
  recommended: value,
  fastest: (a: Dish, b: Dish) => a.eta_minutes - b.eta_minutes || value(a, b),
  value,
  rating: (a: Dish, b: Dish) => b.rating - a.rating || value(a, b),
}

// Match the displayed offer to the selected sort, keeping the cart's kitchen first.
export function groupOffers(dishes: Dish[], cart: Dish[], sort: Sort = 'recommended') {
  const groups = new Map<string, Map<string, Dish>>()
  const inCart = new Set(cart.map((d) => d.id))
  const kitchen = cart[0]?.restaurant_id
  const rank = (a: Dish, b: Dish) =>
    Number(inCart.has(b.id)) - Number(inCart.has(a.id)) ||
    Number(b.restaurant_id === kitchen) - Number(a.restaurant_id === kitchen) ||
    compare[sort](a, b)
  for (const dish of dishes) {
    const choices = groups.get(dish.name) ?? new Map<string, Dish>()
    const old = choices.get(dish.restaurant_id)
    if (!old || rank(dish, old) < 0) choices.set(dish.restaurant_id, dish)
    groups.set(dish.name, choices)
  }
  const offers = Array.from(groups.values(), (choices) => Array.from(choices.values()).sort(rank))
  if (sort !== 'recommended') return offers.sort((a, b) => compare[sort](a[0], b[0]))
  // Put a mix of dishes before repeated portion variants.
  const seen = new Set<string>(),
    top: Dish[][] = [],
    more: Dish[][] = []
  for (const group of offers) {
    const base = group[0].name.split(' (')[0]
    if (seen.has(base)) more.push(group)
    else {
      top.push(group)
      seen.add(base)
    }
  }
  return top.concat(more)
}
