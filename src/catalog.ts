import rawRestaurants from '../data/restaurants.json' with { type: 'json' }
import rawDishes from '../data/dishes.json' with { type: 'json' }
import { z } from 'zod'

export class Problem extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}
export function insist(
  condition: unknown,
  code: string,
  message: string,
  status = 400
): asserts condition {
  if (!condition) throw new Problem(code, message, status)
}
export const centers: Record<string, number[]> = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
export const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg'])
export const allergies = ['peanut', 'tree_nut', 'shellfish', 'dairy', 'soy', 'egg', 'gluten', 'fish']
const aliases: Record<string, string> = {
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  ground_nut: 'peanut',
  ground_nuts: 'peanut',
  moongfali: 'peanut',
  tree_nuts: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashews: 'tree_nut',
  walnuts: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  pistachios: 'tree_nut',
  hazelnut: 'tree_nut',
  hazelnuts: 'tree_nut',
  prawns: 'shellfish',
  shrimps: 'shellfish',
  crab: 'shellfish',
  crabs: 'shellfish',
  shell_fish: 'shellfish',
  treenuts: 'tree_nut',
  treenut: 'tree_nut',
  eggs: 'egg',
  milk: 'dairy',
  lactose: 'dairy',
  wheat: 'gluten',
  soya: 'soy',
  prawn: 'shellfish',
  shrimp: 'shellfish',
  seafood: 'shellfish',
}
export function canonical(list: string[]) {
  const values = list.flatMap((a) => {
    const s = a.trim().toLowerCase().replace(/[ -]+/g, '_')
    return ['nuts', 'nut'].includes(s)
      ? ['peanut', 'tree_nut']
      : s === 'seafood'
        ? ['shellfish', 'fish']
        : [Object.hasOwn(aliases, s) ? aliases[s] : s]
  })
  insist(
    values.every((a) => allergies.includes(a)),
    'UNKNOWN_ALLERGEN',
    'That allergen is not covered by this catalogue. Ordering is paused.'
  )
  return [...new Set(values)]
}
export const person = z.object({
  diet: diet.default('veg'),
  allergens: z.array(z.string().max(32)).max(20).default([]),
  city: z.string().trim().max(40).default('Bengaluru'),
  budget: z.number().int().positive().max(1000000).default(500),
  address: z.string().trim().max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
})
export function profile(input: unknown) {
  const p = person.parse(input),
    city = Object.keys(centers).find(
      (c) =>
        c.toLowerCase() ===
        p.city.toLowerCase().replace('bangalore', 'bengaluru').replace('new delhi', 'delhi')
    )
  insist(city, 'CITY', 'Choose one of the six supported cities.')
  const [lat, lng] = centers[city]
  insist((p.lat == null) === (p.lng == null), 'LOCATION', 'Supply both latitude and longitude.')
  return {
    ...p,
    city,
    address: p.address || city + ' centre',
    allergens: canonical(p.allergens),
    lat: p.lat ?? lat,
    lng: p.lng ?? lng,
  }
}
export type Profile = ReturnType<typeof profile>
export const restaurants = rawRestaurants.map(({ description, ...safe }) => safe)
export type Restaurant = (typeof restaurants)[number]
export type Dish = (typeof rawDishes)[number]
export const byRestaurant = new Map(restaurants.map((r) => [r.id, r]))
export const byDish = new Map(rawDishes.map((d) => [d.id, d]))
const dishNames = [...new Set(rawDishes.map((d) => d.name.toLowerCase()))]
export const menus = new Map<string, Dish[]>()
for (const d of rawDishes) {
  if (!menus.has(d.restaurant_id)) menus.set(d.restaurant_id, [])
  menus.get(d.restaurant_id)!.push(d)
}
export function dietOK(d: Dish, choice: string) {
  return choice === 'jain'
    ? d.veg_type === 'veg' && d.jain_friendly
    : choice === 'veg'
      ? d.veg_type === 'veg'
      : choice === 'eggetarian'
        ? d.veg_type !== 'nonveg'
        : choice === 'nonveg'
}
export function conflict(d: Dish, p: Profile) {
  if (!dietOK(d, p.diet)) return 'DIET'
  if (
    d.allergens.some((a) => p.allergens.includes(a)) ||
    (p.allergens.includes('fish') && /fish/i.test(d.name))
  )
    return 'ALLERGEN'
  return ''
}
export function distance(r: Restaurant, p: Profile) {
  const k = Math.PI / 180
  const a =
    Math.sin(((r.lat - p.lat) * k) / 2) ** 2 +
    Math.cos(p.lat * k) * Math.cos(r.lat * k) * Math.sin(((r.lng - p.lng) * k) / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)))
}
export function travel(r: Restaurant, p: Profile) {
  return Math.ceil((distance(r, p) * 60) / 25)
}
export function detail(d: Dish, r: Restaurant, p: Profile, minutes = travel(r, p)) {
  return {
    ...d,
    dish_id: d.id,
    restaurant_name: r.name,
    cuisine: r.cuisine,
    eta_minutes: d.prep_minutes + minutes,
  }
}
export const filters = z.object({
  dish_name: z.string().max(100).optional(),
  query: z.string().trim().max(100).optional(),
  city: z.string().max(40).optional(),
  cuisine: z.string().max(40).optional(),
  veg: z.boolean().optional(),
  diet: diet.optional(),
  jain_friendly: z.boolean().optional(),
  max_price: z.number().nonnegative().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta: z.number().nonnegative().optional(),
  max_eta_minutes: z.number().nonnegative().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  exclude_allergens: z.array(z.string().max(32)).max(20).optional(),
  restaurant_id: z.string().max(12).optional(),
  limit: z.number().int().min(1).max(100).optional(),
})
export type Filters = z.infer<typeof filters>
// Profile restrictions always win over a more permissive chat request.
// This is the public summary of limits, without the private list of suggested IDs.
export function activeLimits(p: Profile, context: Filters) {
  const diets = ['nonveg', 'eggetarian', 'veg', 'jain'] as const
  const requested = context.diet ?? p.diet
  return {
    diet: diets[Math.max(diets.indexOf(p.diet), diets.indexOf(requested))],
    allergens: [...new Set([...p.allergens, ...canonical(context.exclude_allergens ?? [])])].sort(),
    budget: Math.min(p.budget, context.max_price ?? Infinity),
    max_eta: context.max_eta,
  }
}

export function search(p: Profile, f: Filters, menu = false, context: Filters = {}) {
  const limits = activeLimits(p, context)
  const effective = { ...p, ...limits }
  const avoid = canonical(f.exclude_allergens || [])
  const words = (f.query || '').toLowerCase().split(/\s+/)
  const ceiling = Math.min(limits.budget, f.max_price ?? Infinity)
  const query = f.query?.toLowerCase()
  const namedDish = query && dishNames.some((name) => name.includes(query))
  const results = []
  for (const r of restaurants) {
    if (
      r.city !== p.city ||
      (!menu && !r.is_open) ||
      (f.city && f.city.toLowerCase() !== r.city.toLowerCase()) ||
      (f.restaurant_id && r.id !== f.restaurant_id)
    )
      continue
    if (
      (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase())) ||
      r.rating < (f.min_rating ?? 0)
    )
      continue
    const mins = travel(r, p)
    const matches = menus
      .get(r.id)!
      .filter((d) => {
        if (conflict(d, effective) || (avoid.length && conflict(d, { ...effective, allergens: avoid })))
          return false
        if (
          (f.veg && d.veg_type !== 'veg') ||
          (f.diet && !dietOK(d, f.diet)) ||
          (f.jain_friendly && !d.jain_friendly)
        )
          return false
        if (
          d.price > ceiling ||
          d.prep_minutes + mins >
            Math.min(f.max_eta ?? Infinity, f.max_eta_minutes ?? Infinity, limits.max_eta ?? Infinity)
        )
          return false
        if (d.spice_level < (f.min_spice ?? 0) || d.spice_level > (f.max_spice ?? 5)) return false
        if (f.dish_name && !d.name.toLowerCase().includes(f.dish_name.toLowerCase())) return false
        if (namedDish && !d.name.toLowerCase().includes(query!)) return false
        const hay = (r.name + ' ' + r.cuisine + ' ' + d.name + ' ' + r.id + ' ' + d.id).toLowerCase()
        return words.every((w) => hay.includes(w))
      })
      .map((d) => detail(d, r, p, mins))
    if (matches.length || menu)
      results.push({
        ...r,
        restaurant_id: r.id,
        distance_km: Math.round(distance(r, p) * 100) / 100,
        travel_minutes: mins,
        eta_minutes: matches.length ? Math.min(...matches.map((d) => d.eta_minutes)) : 0,
        min_price: matches.length ? Math.min(...matches.map((d) => d.price)) : 0,
        dishes: matches.sort((a, b) => b.rating - a.rating || a.price - b.price),
      })
  }
  return results
    .sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes)
    .slice(0, f.limit ?? 100)
}
export type Line = { dish_id: string; quantity: number }
export function basket(p: Profile, lines: Line[]) {
  const items = lines.map((line) => {
    const d = byDish.get(line.dish_id)
    insist(d, 'UNKNOWN_DISH', 'Dish not found.')
    const r = byRestaurant.get(d.restaurant_id)!
    insist(r.is_open, 'CLOSED', r.name + ' is closed.')
    insist(r.city === p.city, 'CITY', 'This restaurant is outside your delivery city.')
    const reason = conflict(d, p)
    insist(
      !reason,
      reason,
      reason === 'DIET'
        ? 'This dish conflicts with your diet.'
        : 'This dish contains an excluded allergen.'
    )
    insist(
      Number.isInteger(line.quantity) && line.quantity >= 1 && line.quantity <= 100,
      'QUANTITY',
      'Use 1 to 100 portions per dish.'
    )
    return { ...detail(d, r, p), ...line, subtotal: d.price * line.quantity }
  })
  insist(
    new Set(items.map((d) => d.restaurant_id)).size <= 1,
    'RESTAURANT',
    'Your cart is for one restaurant. Clear it before switching kitchens.'
  )
  const total = items.reduce((s, i) => s + i.subtotal, 0)
  return {
    items,
    total,
    currency: 'INR',
    budget: p.budget,
    over_budget: total > p.budget,
    requires_double_confirmation: total > 2000,
    eta_minutes: Math.max(0, ...items.map((i) => i.eta_minutes)),
    address: p.address,
    city: p.city,
  }
}
export type Basket = ReturnType<typeof basket>

// Chat may tighten the saved profile. Recheck the whole proposed basket, including existing lines.
export function checkRequest(cart: Basket, p: Profile, constraints: Filters) {
  const limits = activeLimits(p, constraints)
  const limit = limits.budget
  insist(
    cart.total <= limit,
    'BUDGET',
    'This cart exceeds the ₹' + limit + ' limit. Reduce the quantity or change your budget.'
  )
  for (const item of cart.items) {
    const blocked = conflict(item, { ...p, ...limits })
    insist(
      !blocked,
      'PREFERENCE',
      item.name + ' conflicts with your diet or exclusions. Remove it or choose a replacement.'
    )
    insist(
      item.eta_minutes <= (limits.max_eta ?? Infinity),
      'ETA',
      item.name + ' would arrive too late. Remove it or choose a faster dish.'
    )
  }
}
