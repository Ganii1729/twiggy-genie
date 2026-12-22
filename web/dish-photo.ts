import type { Dish } from './api'

// Keep portion suffixes in the key. A combo has its own photo, even at the same restaurant.
export function dishPhotoPath(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-$/, '')
  return '/dishes/' + key + '.webp'
}

// Keep one card per exact name. An existing cart line takes priority when several kitchens offer it.
export function groupOffers(dishes: Dish[], cart: Dish[]) {
  const groups = new Map<string, Map<string, Dish>>()
  const inCart = new Set(cart.map((d) => d.id))
  const kitchen = cart[0]?.restaurant_id
  for (const dish of dishes) {
    const choices = groups.get(dish.name) ?? new Map<string, Dish>()
    if (!choices.has(dish.restaurant_id) || inCart.has(dish.id)) choices.set(dish.restaurant_id, dish)
    groups.set(dish.name, choices)
  }
  return Array.from(groups.values(), (choices) =>
    Array.from(choices.values()).sort(
      (a, b) =>
        Number(b.restaurant_id === kitchen) - Number(a.restaurant_id === kitchen) ||
        a.price - b.price ||
        a.eta_minutes - b.eta_minutes
    )
  )
}
