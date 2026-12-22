import { z } from 'zod'
import { basket, filters, search, insist, conflict, dietOK, Problem, type Filters } from './catalog.ts'
import { change, checkout, preview, lookup, type State, type Quote } from './store.ts'

const str = z.string(),
  num = z.number(),
  bool = z.boolean()
const dish = z.object({
  id: str,
  dish_id: str,
  name: str,
  restaurant_id: str,
  restaurant_name: str,
  cuisine: str,
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: bool,
  spice_level: num,
  allergens: z.array(str),
  price: num,
  rating: num,
  prep_minutes: num,
  eta_minutes: num,
})
const restaurant = z.object({
  id: str,
  restaurant_id: str,
  name: str,
  cuisine: str,
  city: str,
  lat: num,
  lng: num,
  rating: num,
  open_hours: str,
  is_open: bool,
  price_band: num,
  distance_km: num,
  travel_minutes: num,
  eta_minutes: num,
  min_price: num,
  dishes: z.array(dish),
})
const cart = z.object({
  items: z.array(dish.extend({ quantity: num, subtotal: num })),
  total: num,
  currency: str,
  budget: num,
  over_budget: bool,
  requires_double_confirmation: bool,
  eta_minutes: num,
  address: str,
  city: str,
})
const order = z.object({
  order_id: str,
  created_at: num,
  status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']),
  cart,
  can_cancel: bool,
  next_update_at: num.nullable(),
})
const quote = z.object({
  confirmation_id: str,
  expires_at: num,
  step: num,
  requires_confirmation: bool,
  cart,
  total: num,
  source: str,
})
const orderInput = z.strictObject({ order_id: str.min(1).max(80) })
const dishId = str.regex(/^D\d{4}$/)
const specs = {
  search_restaurants: [
    'Find open restaurants and matching dishes in the delivery city. Prices are INR. ETA is in minutes. Diet and allergy exclusions always apply.',
    filters.strict(),
    z.object({ restaurants: z.array(restaurant) }),
  ],
  get_menu: [
    'Read the compatible menu by restaurant_id, including availability. Closed kitchens cannot take orders.',
    filters.extend({ restaurant_id: str.regex(/^R\d{3}$/) }).strict(),
    restaurant,
  ],
  add_to_cart: [
    'Add a dish by ID. Use mode set for absolute quantity, 0 removes. replace_dish_id swaps atomically. All lines must fit your budget and come from one kitchen.',
    z.strictObject({
      dish_id: dishId,
      quantity: z.number().int().min(0).max(100).optional(),
      mode: z.enum(['add', 'set']).optional(),
      replace_dish_id: dishId.optional(),
    }),
    cart,
  ],
  view_cart: ['Show your current cart, delivery estimate and total.', z.strictObject({}), cart],
  preview_order: [
    'Review the exact cart and address. Show the user and wait for explicit yes. ID expires in 180 seconds.',
    z.strictObject({}),
    quote,
  ],
  place_order: [
    'Only after an explicit yes. If placed is false ask again and use the new confirmation_id. Never retry automatically.',
    z.strictObject({ confirmation_id: str.min(1).max(128) }),
    z.object({
      placed: bool,
      cart,
      order_id: str.optional(),
      status: str.optional(),
      created_at: num.optional(),
      next_update_at: num.nullable().optional(),
      can_cancel: bool.optional(),
      confirmation_id: str.optional(),
      expires_at: num.optional(),
      step: num.optional(),
      total: num.optional(),
      source: str.optional(),
      requires_confirmation: bool.optional(),
      message: str.optional(),
    }),
  ],
  track_order: ['Read the current simulated status for your order.', orderInput, order],
  cancel_order: ['Cancel your order before preparation begins.', orderInput, order],
} as const
export type Tool = keyof typeof specs
type Inputs<K extends Tool> = z.infer<(typeof specs)[K][1]>
type Outputs<K extends Tool> = z.infer<(typeof specs)[K][2]>
let listing: unknown
export function listTools() {
  return (listing ??= Object.entries(specs).map(([name, [description, input, output]]) => ({
    name,
    description,
    inputSchema: z.toJSONSchema(input),
    outputSchema: z.toJSONSchema(output),
    annotations: {
      readOnlyHint: ['search_restaurants', 'get_menu', 'view_cart', 'track_order'].includes(name),
      destructiveHint: ['place_order', 'cancel_order'].includes(name),
      openWorldHint: false,
    },
  })))
}
export class Toolbox {
  db: D1Database
  user: State
  source: Quote['source']
  trace: (event: object) => void
  constructor(
    db: D1Database,
    user: State,
    source: Quote['source'] = 'tool',
    trace: (e: object) => void = () => {}
  ) {
    this.db = db
    this.user = user
    this.source = source
    this.trace = trace
  }
  async edit(a: Inputs<'add_to_cart'>, context: Filters) {
    const u = this.user
    const quantity = a.quantity ?? 1
    let lines = u.cart.map((l) => ({ ...l }))
    if (a.replace_dish_id) {
      insist(
        quantity > 0 && lines.some((l) => l.dish_id === a.replace_dish_id),
        'SWAP',
        'Choose a dish in your cart to swap.'
      )
      lines = lines.filter((l) => l.dish_id !== a.replace_dish_id)
    }
    const line = lines.find((l) => l.dish_id === a.dish_id)
    if (quantity === 0) {
      insist(line, 'MISSING', 'This item is not in the cart.')
      lines = lines.filter((l) => l !== line)
    } else if (line) line.quantity = a.mode === 'set' ? quantity : line.quantity + quantity
    else lines.push({ dish_id: a.dish_id, quantity })
    const next = basket(u.profile, lines)
    if (quantity > 0) {
      insist(
        next.total <= (context.max_price ?? Infinity),
        'BUDGET',
        'This would exceed the limit you gave Genie. Clear the cart to start a different order.'
      )
      for (const item of next.items) {
        insist(
          !conflict(item, { ...u.profile, allergens: context.exclude_allergens ?? [] }) &&
            dietOK(item, context.diet ?? u.profile.diet),
          'PREFERENCE',
          'This conflicts with your request. Check your cart.'
        )
        insist(
          item.eta_minutes <= (context.max_eta ?? Infinity),
          'ETA',
          'That dish would arrive too late.'
        )
      }
    }
    insist(
      !next.over_budget,
      'BUDGET',
      '₹' +
        next.total +
        ' exceeds your ₹' +
        next.budget +
        ' budget. Reduce the quantity or change your budget in Preferences. Cart unchanged.'
    )
    await change(this.db, u, { cart: lines, quote: null, context: lines.length ? context : {} })
    return next
  }
  async call<K extends Tool>(
    name: K,
    raw: unknown,
    context: Filters = this.user.context
  ): Promise<Outputs<K>> {
    insist(Object.hasOwn(specs, name), 'TOOL', 'Unknown tool.')
    const spec = specs[name],
      a = spec[1].parse(raw)
    const start = Date.now()
    const args = name === 'place_order' ? { confirmation_id: '[redacted]' } : a
    this.trace({ phase: 'start', name, args })
    const db = this.db,
      u = this.user
    try {
      let result: unknown
      switch (name) {
        case 'search_restaurants':
          result = {
            restaurants: search(u.profile, a as Filters).map((r) => ({
              ...r,
              dishes: r.dishes.slice(0, this.source === 'chat' ? 25 : 3),
            })),
          }
          break
        case 'get_menu':
          result = search(u.profile, a as Filters, true)[0]
          insist(result, 'RESTAURANT', 'Restaurant unavailable in this city.', 404)
          break
        case 'view_cart':
          result = basket(u.profile, u.cart)
          break
        case 'add_to_cart':
          result = await this.edit(a as Inputs<'add_to_cart'>, context)
          break
        case 'preview_order':
          result = await preview(db, u, this.source)
          break
        case 'place_order':
          result = await checkout(db, u, (a as Inputs<'place_order'>).confirmation_id, this.source)
          break
        case 'track_order':
        case 'cancel_order':
          result = await lookup(db, u, (a as Inputs<'track_order'>).order_id, name === 'cancel_order')
          break
      }
      const valid = spec[2].parse(result) as Outputs<K>
      this.trace({ phase: 'ok', name, ms: Date.now() - start })
      return valid
    } catch (e) {
      this.trace({ phase: 'error', name, ms: Date.now() - start })
      throw e
    }
  }
}
export function explain(err: unknown) {
  if (err instanceof Problem) return err
  if (err instanceof z.ZodError)
    return new Problem(
      'INVALID',
      err.issues
        .map((i) => i.path.join('.') + ' ' + i.message)
        .join(', ')
        .slice(0, 350)
    )
  return new Problem('SERVER', 'Could not finish this request. Please retry.', 500)
}
