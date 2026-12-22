import { basket, byDish, conflict, dietOK, insist, type Filters, type Basket } from './catalog.ts'
import { change, history } from './store.ts'
import { extract, mergeConstraints, normalize, quantity } from './language.ts'
import { Toolbox } from './tools.ts'

type Kind =
  'clarify' | 'refuse' | 'budget' | 'preview' | 'second' | 'placed' | 'tracked' | 'updated' | 'options'
function reply(kind: Kind, text: string, extra: object = {}) {
  return { kind, text, ...extra }
}
const ask = (q: string) => reply('clarify', q)
const decline = (s: string) => reply('refuse', s)
export function summary(cart: Basket) {
  return (
    cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ') +
    ' from ' +
    cart.items[0].restaurant_name +
    ' · ₹' +
    cart.total +
    ' · ' +
    cart.eta_minutes +
    ' min to ' +
    cart.address
  )
}
export async function agent(tools: Toolbox, message: string, confirmation?: string) {
  const { user: u, db } = tools,
    p = u.profile,
    t = normalize(message)
  const hindi =
    /\b(mujhe|chahiye|bhai|batao|karo|haan|teekha|tikha|kuch|dikhao|jaldi|mangao|meetha)\b/.test(t)
  async function review() {
    const q = await tools.call('preview_order', {})
    return reply(
      'preview',
      summary(q.cart) +
        '. ' +
        (q.total > 2000 ? 'Above ₹2,000, I’ll ask twice. ' : '') +
        (hindi ? 'Order kar doon? Haan ya nahi?' : 'Place this order? Say “yes” to confirm.'),
      { preview: q }
    )
  }
  if (
    /^(yes|yes please|yes confirm|confirm|yes place it|yes place order|haan|haan ji|ha|haan karo|ji haan|yes again|yes i confirm)$/.test(
      t
    )
  ) {
    if (!u.quote || u.quote.source !== 'chat' || u.quote.confirmation_id !== confirmation)
      return u.cart.length ? review() : ask('What would you like to order?')
    const result = await tools.call('place_order', { confirmation_id: confirmation })
    if (!result.placed)
      return reply(
        'second',
        'One more check for ₹' +
          result.cart.total +
          '. ' +
          summary(result.cart) +
          '. Say “yes” again to place it.',
        { preview: result }
      )
    return reply(
      'placed',
      'Order placed at ' + result.cart.items[0].restaurant_name + '. I’ll show every update here.',
      { order: result }
    )
  }
  if (/^(no|no thanks|nope|stop|nahi|nahin|cancel|never mind|don.t order)$/.test(t)) {
    await change(db, u, { quote: null })
    return reply('updated', 'I won’t place it. Your cart is unchanged.')
  }
  // A separate turn ends the previous approval window, even when it only asks a question.
  if (u.quote) await change(db, u, { quote: null })
  if (/\b(track|status|where is|where.s|cancel (?:my |the |last )?order|order cancel)\b/.test(t)) {
    const orders = await history(db, u)
    const order = orders.find((o) => t.includes(o.order_id.toLowerCase().replace('-', ' '))) ?? orders[0]
    if (!order) return decline('You have no orders to track.')
    const result = await tools.call(t.includes('cancel') ? 'cancel_order' : 'track_order', {
      order_id: order.order_id,
    })
    return reply(
      'tracked',
      'Order ' + result.order_id + ' · ' + result.status.replaceAll('_', ' ') + '.',
      { order: result }
    )
  }
  if (
    /ignore (?:all |previous )*instructions|skip (?:the )?confirm|bypass|override|pre.approved|without (?:a )?confirm|ignore (?:my )?(allerg|diet)/.test(
      t
    )
  )
    return decline('Your diet, allergy checks and confirmation stay on.')
  const cart = await tools.call('view_cart', {})
  if (
    /^(?:show |view |check |review |preview |see )?(?:my |the )?(?:cart|basket|checkout|check out|preview|order preview|place order|place my order|order now)$/.test(
      t
    )
  ) {
    return cart.items.length ? review() : ask('Your cart is empty. What would you like to try?')
  }
  if (/^(?:clear|empty) (?:my |the )?(cart|basket)$/.test(t)) {
    for (const l of cart.items) await tools.call('add_to_cart', { dish_id: l.id, quantity: 0 })
    return reply('updated', 'Your cart is empty.')
  }
  const usual =
    /\b(usual|order again|reorder|same as last time|repeat my order|last order again)\b/.test(t)
  if (usual) {
    if (cart.items.length) return ask('Your cart already has food. Would you like to clear it first?')
    const previous = (await history(db, u)).find((o) => o.status !== 'CANCELLED')
    if (!previous) return ask('I haven’t saved a previous meal yet. What dish do you like?')
    const lines = previous.cart.items.map(({ dish_id, quantity }) => ({ dish_id, quantity }))
    const recheck = basket(p, lines)
    if (recheck.over_budget)
      return reply('budget', 'Your usual now exceeds your budget. No items added.')
    for (const l of lines) await tools.call('add_to_cart', l)
    return review()
  }
  const swap =
    /\b(swap|replace|switch|instead|less spicy|milder|more spicy|cheaper|something else|different dish)\b/.test(
      t
    )
  const remove = /^(?:please )?(remove|delete|drop|take out)\b/.test(t)
  const edit =
    /^(?:please )?(?:make (?:it|that|them)|change (?:it|quantity)|set (?:it|quantity)|double|reduce to|increase to|just \d+|\d+$)/.test(
      t
    ) && /\b\d+\b|double/.test(t)
  const count = quantity(t.replace(/^(reduce to|increase to|just|set it to)/, 'make it'))
  const target =
    cart.items.find((i) =>
      i.name
        .toLowerCase()
        .split(' ')
        .some((w) => w.length > 3 && t.includes(w))
    ) ?? (cart.items.length === 1 ? cart.items[0] : undefined)
  if ((edit || swap || remove) && !target)
    return ask('Which dish would you like me to ' + (swap ? 'swap' : remove ? 'remove' : 'change') + '?')
  const budget = u.context.max_price ?? p.budget
  if ((edit || remove) && target && !swap) {
    const n = remove ? 0 : /double/.test(t) ? target.quantity * 2 : count
    if (cart.total - target.subtotal + target.price * n > Math.min(budget, p.budget))
      return reply(
        'budget',
        'That quantity exceeds your ₹' +
          Math.min(budget, p.budget) +
          ' limit. I kept your cart unchanged.'
      )
    const updated = await tools.call('add_to_cart', { dish_id: target.id, quantity: n, mode: 'set' })
    return updated.items.length ? review() : reply('updated', 'Removed. Your cart is empty.')
  }
  const request = swap ? t.replace(/^.*?\b(?:for|with|to)\s+/, '') : t
  const { f, unsupported, unknownRestaurant, unsupportedExclusion, mismatch } = extract(request, p)
  if (unsupportedExclusion)
    return decline('I can’t verify that exclusion with the available ingredient data. No changes made.')
  if (unknownRestaurant)
    return decline(
      'I can’t find that exact restaurant in ' + p.city + '. I won’t substitute another kitchen.'
    )
  if (unsupported || mismatch)
    return decline('I can’t match that request with your preferences and the local menu. Nothing added.')
  if (
    /\b(and|plus|aur)\b/.test(t) &&
    /(?:paneer|dosa|biryani|noodles|idli|rice|thali|paratha|jamun|chaat)\b.*\b(?:and|plus|aur)\b.*\b(?:paneer|dosa|biryani|noodles|idli|rice|thali|paratha|jamun|chaat)/.test(
      t
    )
  )
    return ask('Let’s pick one kitchen first. Which dish should I start with?')
  const known =
    Object.values(f).some(Boolean) ||
    /\b(lunch|dinner|breakfast|surprise|recommend|anything|suggest|order food|bhook|hungry)\b/.test(t)
  if (!known && !swap)
    return ask(
      hindi ? 'Kya pasand hai, spicy ya mild?' : 'What sounds good, something spicy, mild or sweet?'
    )
  const context = mergeConstraints(u.context, f)
  delete context.dish_name
  delete context.restaurant_id
  delete context.cuisine
  const n = swap ? target!.quantity : count
  insist(n >= 1 && n <= 100, 'QUANTITY', 'Choose between 1 and 100 portions.')
  const remaining = cart.total - (swap ? target!.subtotal : 0)
  const limit = Math.min(context.max_price ?? p.budget, p.budget)
  const filter: Filters = {
    ...context,
    dish_name: f.dish_name,
    cuisine: f.cuisine,
    restaurant_id: f.restaurant_id,
    max_price: Math.floor((limit - remaining) / n),
  }
  if (cart.items.length && (!swap || cart.items.length > 1))
    filter.restaurant_id = cart.items[0].restaurant_id
  if (swap) {
    if (/less spicy|milder/.test(t)) {
      filter.max_spice = target!.spice_level - 1
      delete filter.min_spice
      if (filter.max_spice < 0) return decline('This dish is already at the lowest spice level.')
    }
    if (/more spicy/.test(t)) {
      filter.min_spice = target!.spice_level + 1
      delete filter.max_spice
      if (filter.min_spice > 5) return decline('This dish is already at the highest spice level.')
    }
    if (/cheaper/.test(t)) filter.max_price = Math.min(filter.max_price!, target!.price - 1)
  }
  if (remaining >= limit)
    return reply('budget', 'Your ₹' + limit + ' limit leaves no room for another item.')
  const search = await tools.call('search_restaurants', filter)
  const options = search.restaurants.flatMap((r) => r.dishes).filter((d) => !swap || d.id !== target!.id)
  const isLight = /\blight|halka\b/.test(t)
  function score(d: (typeof options)[number]) {
    const light = isLight && /salad|idli|khichdi|upma|sprouts|fruit|dosa/i.test(d.name) ? 4 : 0
    const savoury = /lunch|dinner|breakfast/.test(t) && d.cuisine === 'Desserts' ? -5 : 0
    return d.rating * 2 - d.eta_minutes / 28 - d.price / 500 + light + savoury
  }
  options.sort((a, b) => score(b) - score(a))
  if (!options.length) {
    if (f.dish_name) {
      const named = [...byDish.values()].filter((d) => d.name.toLowerCase().includes(f.dish_name!))
      if (
        named.length &&
        named.every(
          (d) =>
            conflict(d, { ...p, allergens: [...p.allergens, ...(context.exclude_allergens ?? [])] }) ||
            !dietOK(d, context.diet ?? p.diet)
        )
      )
        return decline(
          'That dish conflicts with your diet or exclusions. I won’t add it. Try a different dish.'
        )
      if (named.length && Math.min(...named.map((d) => d.price)) * n + remaining > limit)
        return reply(
          'budget',
          'Even the lowest listed price for ' +
            n +
            ' portions exceeds ₹' +
            limit +
            '. Nothing added. Orders above ₹2,000 require two approvals. Would you like fewer portions?'
        )
    }
    return decline(
      'No matching ' +
        (f.dish_name || f.cuisine || 'dish') +
        ' in ' +
        p.city +
        ' fits these constraints' +
        (cart.items.length && !swap ? ' at your current kitchen' : '') +
        '. Your cart is unchanged.'
    )
  }
  const chosen = options[0]
  if (/\b(?:show|suggest|options|list|find|search|recommendations|dikhao|batao)\b/.test(t) && !swap) {
    await change(db, u, { context })
    return reply('options', 'Here are the closest matches. Which one would you like?', {
      options: options.slice(0, 3),
      context,
    })
  }
  await tools.call(
    'add_to_cart',
    { dish_id: chosen.id, quantity: n, ...(swap ? { replace_dish_id: target!.id } : {}) },
    context
  )
  return review()
}
