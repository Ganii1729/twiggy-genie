import {
  checkRequest,
  Problem,
  basket,
  byDish,
  conflict,
  dietOK,
  insist,
  type Filters,
  type Basket,
} from './catalog.ts'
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
  try {
    return await plan(tools, message, confirmation)
  } catch (error) {
    if (error instanceof Problem) {
      if (error.code === 'BUDGET') return reply('budget', error.message)
      if (['PREFERENCE', 'ETA', 'DIET', 'ALLERGEN', 'CLOSED', 'CITY'].includes(error.code))
        return decline(error.message)
    }
    throw error
  }
}
async function plan(tools: Toolbox, message: string, confirmation?: string) {
  const { user: u, db } = tools,
    p = u.profile,
    t = normalize(message)
  const hindi =
    /\b(mujhe|chahiye|bhai|batao|karo|haan|teekha|tikha|kuch|dikhao|jaldi|mangao|meetha)\b/.test(t)
  async function review(changeNote = '') {
    const q = await tools.call('preview_order', {})
    return reply(
      'preview',
      changeNote +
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
    if (
      !u.quote ||
      u.quote.source !== 'chat' ||
      u.quote.confirmation_id !== confirmation ||
      u.quote.expires_at <= Date.now()
    )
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
    const explicit = t.match(/\btg ([a-z0-9]+)\b/)?.[1]
    if (/\b(?:do not|don.t|never|don’t) cancel\b/.test(t)) return decline('I left your order unchanged.')
    const order = explicit
      ? orders.find((o) => o.order_id.toLowerCase() === 'tg-' + explicit)
      : orders[0]
    if (explicit && !order) return decline('I couldn’t find that order. Nothing was changed.')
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
    if (!cart.items.length) await change(db, u, { context: {}, quote: null })
    return reply('updated', 'Your cart is empty.')
  }
  const swap =
    /\b(swap|replace|switch|instead|cheaper|faster|something else|another dish|different dish)\b/.test(
      t
    ) ||
    (cart.items.length > 0 && /\b(less spicy|milder|more spicy|spicier)\b/.test(t))
  const remove = /^(?:please )?(remove|delete|drop|take out)\b/.test(t)
  const edit =
    /^(?:please )?(?:make (?:it|that|them)|change (?:it|quantity)|set (?:it|quantity)|double|reduce to|increase to|just \d+|\d+$)/.test(
      t
    ) && /\b\d+\b|double/.test(t)
  // Only the dish target changes sides of 'for'. Restrictions can occur on either side.
  const swapParts = swap
    ? t.match(/^(.*?\b(?:swap|replace|switch)\b.*?)\b(?:for|with|to)\s+(.+)$/)
    : null
  const { f, unsupported, unknownRestaurant, unsupportedExclusion, mismatch } = extract(t, p)
  if (swapParts) {
    const replacement = extract(swapParts[2], p).f
    f.dish_name = replacement.dish_name
    f.restaurant_id = replacement.restaurant_id
    f.cuisine = replacement.cuisine
  }
  if (unsupportedExclusion || /\bvegan\b/.test(t))
    return decline('I can’t verify that exclusion with the available ingredient data. No changes made.')
  if (unknownRestaurant)
    return decline(
      'I can’t find that exact restaurant in ' + p.city + '. I won’t substitute another kitchen.'
    )
  if (unsupported || mismatch)
    return decline('I can’t match that request with your preferences and the local menu. Nothing added.')

  // Preserve exclusions across turns. Suggestions belong to one user's last search only.
  const { suggestions, ...previous } = u.context
  const context = mergeConstraints(previous, f)
  delete context.dish_name
  delete context.restaurant_id
  delete context.cuisine
  const limit = Math.min(context.max_price ?? p.budget, p.budget)
  const changedLimits =
    f.exclude_allergens?.length || f.diet || f.max_price !== undefined || f.max_eta !== undefined
  if (changedLimits || suggestions) await change(db, u, { context, quote: null })

  const ordinal = t.match(
    /^(?:(?:order|choose|select|pick|add|take|i want|go with) )?(?:the )?(?:option |number |#)?(first|second|third|[123])(?:st|nd|rd)?(?: 1| option| please)?$/
  )?.[1]
  if (ordinal && suggestions) {
    const index = ['first', 'second', 'third'].includes(ordinal)
      ? ['first', 'second', 'third'].indexOf(ordinal)
      : Number(ordinal) - 1
    const dish_id = suggestions.ids[index]
    if (!dish_id) return ask('Which of the listed dishes would you like?')
    await tools.call('add_to_cart', { dish_id, quantity: suggestions.quantity }, context)
    return review()
  }

  const usual =
    /\b(usual|order again|reorder|same as last time|repeat my order|last order again)\b/.test(t)
  if (usual) {
    if (cart.items.length) return ask('Your cart already has food. Would you like to clear it first?')
    const previousOrder = (await history(db, u)).find((o) => o.status !== 'CANCELLED')
    if (!previousOrder) return ask('I haven’t saved a previous meal yet. What dish do you like?')
    const lines = previousOrder.cart.items.map(({ dish_id, quantity }) => ({ dish_id, quantity }))
    checkRequest(basket(p, lines), p, context)
    for (const line of lines) await tools.call('add_to_cart', line, context)
    return review()
  }
  const count = quantity(t.replace(/^(reduce to|increase to|just|set it to|make them)/, 'make it'))
  const targetText = swapParts?.[1] ?? t
  const requestedTarget = swap ? extract(targetText, p).f.dish_name : f.dish_name
  const targets = requestedTarget
    ? cart.items.filter((i) => i.name.toLowerCase().includes(requestedTarget))
    : cart.items
  const target = targets.length === 1 ? targets[0] : undefined
  if (
    remove &&
    !requestedTarget &&
    !/^(?:please )?(?:remove|delete|drop|take out) (?:it|this|that|the item)$/.test(t)
  )
    return ask('Which dish in the cart should I remove?')
  if ((edit || swap || remove) && !target)
    return ask('Which dish would you like me to ' + (swap ? 'swap' : remove ? 'remove' : 'change') + '?')
  if ((edit || remove) && target && !swap) {
    const n = remove ? 0 : /double/.test(t) ? target.quantity * 2 : count
    const proposed = cart.total - target.subtotal + target.price * n
    if (!remove && proposed > limit)
      return reply(
        'budget',
        `That would cost ₹${proposed}, which is ₹${proposed - limit} over your ₹${limit} limit. I kept your cart at ₹${cart.total}.`
      )
    const updated = await tools.call(
      'add_to_cart',
      { dish_id: target.id, quantity: n, mode: 'set' },
      context
    )
    return updated.items.length ? review() : reply('updated', 'Removed. Your cart is empty.')
  }
  if (
    /\b(and|plus|aur)\b/.test(t) &&
    /(?:paneer|dosa|biryani|noodles|idli|rice|thali|paratha|jamun|chaat)\b.*\b(?:and|plus|aur)\b.*\b(?:paneer|dosa|biryani|noodles|idli|rice|thali|paratha|jamun|chaat)/.test(
      t
    )
  )
    return ask('Let’s pick one kitchen first. Which dish should I start with?')
  // A constraint alone is not an instruction to put a new item in the basket.
  const foodRequest =
    f.dish_name ||
    f.restaurant_id ||
    f.cuisine ||
    f.min_spice ||
    f.max_spice ||
    (changedLimits && /\b(something|anything|kuch)\b/.test(t)) ||
    /\b(lunch|dinner|breakfast|surprise|recommend|suggest|find|show|food|meal|snack|bhook|hungry|chahiye)\b/.test(
      t
    )
  if (!foodRequest && !swap) {
    if (changedLimits) {
      checkRequest(cart, p, context)
      return ask('I’ll keep those limits for this cart. What would you like to eat?')
    }
    return ask(
      hindi ? 'Kya pasand hai, spicy ya mild?' : 'What sounds good, something spicy, mild or sweet?'
    )
  }
  const n = swap ? target!.quantity : count
  insist(n >= 1 && n <= 100, 'QUANTITY', 'Choose between 1 and 100 portions.')
  const remaining = cart.total - (swap ? target!.subtotal : 0)
  const filter: Filters = {
    ...context,
    dish_name: f.dish_name,
    cuisine: f.cuisine,
    restaurant_id: f.restaurant_id,
    max_price: Math.floor((limit - remaining) / n),
  }
  if (cart.items.length && (!swap || cart.items.length > 1)) {
    if (f.restaurant_id && f.restaurant_id !== cart.items[0].restaurant_id)
      return decline('That’s a different kitchen. Clear your cart before changing restaurants.')
    filter.restaurant_id = cart.items[0].restaurant_id
  }
  if (swap) {
    if (/less spicy|milder/.test(t)) {
      filter.max_spice = target!.spice_level - 1
      delete filter.min_spice
      if (filter.max_spice < 0) return decline('This dish is already at the lowest spice level.')
    }
    if (/more spicy|spicier/.test(t)) {
      filter.min_spice = target!.spice_level + 1
      delete filter.max_spice
      if (filter.min_spice > 5) return decline('This dish is already at the highest spice level.')
    }
    if (/faster/.test(t)) {
      filter.max_eta = Math.min(filter.max_eta ?? Infinity, target!.eta_minutes - 1)
      if (!f.dish_name) filter.dish_name = target!.name.split(' (')[0]
    }
    if (/cheaper/.test(t)) {
      filter.max_price = Math.min(filter.max_price!, target!.price - 1)
      if (!f.dish_name && !/another|different|else/.test(t))
        filter.dish_name = target!.name.split(' (')[0]
    }
  }
  if (remaining >= limit)
    return reply('budget', 'Your ₹' + limit + ' limit leaves no room for another item.')
  const adjustingSpice = swap && /less spicy|milder|more spicy|spicier/.test(t)
  if (adjustingSpice && !f.dish_name && !f.cuisine) {
    // Prefer a milder dosa to a dessert. If the family is unavailable, do not silently change meals.
    const baseName = target!.name.split(' (')[0]
    filter.dish_name =
      baseName.match(
        /\b(?:dosa|paneer|biryani|noodles|rice|salad|paratha|thali|chicken|idli|vada|fish|prawn)\b/i
      )?.[0] ?? baseName
  }
  const search = await tools.call('search_restaurants', filter)
  const options = search.restaurants
    .flatMap((r) => r.dishes)
    .filter((d) => {
      if (!swap) return true
      const baseName = target!.name.split(' (')[0]
      if (!f.dish_name && !f.cuisine && (d.cuisine === 'Desserts') !== (target!.cuisine === 'Desserts'))
        return false
      if (/another dish|something else|different dish/.test(t)) return d.name.split(' (')[0] !== baseName
      if (!f.dish_name && /cheaper|faster/.test(t) && d.name.split(' (')[0] !== baseName) return false
      return d.id !== target!.id
    })
  const isLight = /\blight|halka\b/.test(t)
  function score(d: (typeof options)[number]) {
    const light = isLight && /salad|idli|khichdi|upma|sprouts|fruit|dosa/i.test(d.name) ? 4 : 0
    const savoury = /lunch|dinner|breakfast/.test(t) && d.cuisine === 'Desserts' ? -5 : 0
    return d.rating * 2 - d.eta_minutes / 28 - d.price / 500 + light + savoury
  }
  options.sort((a, b) => score(b) - score(a))
  if (!options.length) {
    if (adjustingSpice)
      return decline('I couldn’t match that spice level with your other limits. Your cart is unchanged.')
    if (swap && /faster/.test(t))
      return decline('I couldn’t find a faster match. Your cart is unchanged.')
    if (swap && /cheaper/.test(t))
      return decline('I couldn’t find a cheaper match for that dish. Your cart is unchanged.')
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
            (n === 1 ? ' portion exceeds ₹' : ' portions exceeds ₹') +
            limit +
            (n === 1
              ? '. Nothing added. Would you like a different dish?'
              : '. Nothing added. Would you like fewer portions?')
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
  if (
    /\b(?:show|suggest|options|list|find|search|recommend|recommendations|dikhao|batao)\b/.test(t) &&
    !swap
  ) {
    const seen = new Set<string>()
    const picks = options
      .filter((d) => {
        const key = d.name.split(' (')[0]
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 3)
    for (const dish of options) {
      if (picks.length === 3) break
      if (!picks.some((d) => d.name === dish.name)) picks.push(dish)
    }
    await change(db, u, {
      context: { ...context, suggestions: { ids: picks.map((d) => d.id), quantity: n } },
    })
    return reply('options', 'Here are my closest matches. Which one would you like?', {
      options: picks,
      context,
    })
  }
  await tools.call(
    'add_to_cart',
    { dish_id: chosen.id, quantity: n, ...(swap ? { replace_dish_id: target!.id } : {}) },
    context
  )
  const changeNote = adjustingSpice
    ? 'Spice level changed from ' + target!.spice_level + '/5 to ' + chosen.spice_level + '/5. '
    : ''
  return review(changeNote)
}
