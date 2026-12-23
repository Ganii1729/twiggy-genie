import { byDish, restaurants, type Filters, type Profile } from './catalog.ts'

// Phrase prototypes for fuzzy cravings. Exact slots and safety checks take precedence.
const examples: Record<string, string[]> = {
  Desserts: [
    'something sweet',
    'sweet craving',
    'meetha khana hai',
    'a treat after dinner',
    'sugar craving',
    'mithai',
  ],
  'Street Food': [
    'street snacks',
    'evening snack',
    'crispy chaat',
    'chatpata snack',
    'quick bite',
    'snacks',
  ],
  Healthy: ['protein bowl', 'healthy meal', 'fresh salad', 'light food', 'high protein', 'fitness food'],
  'South Indian': [
    'south indian breakfast',
    'south indian food',
    'crispy breakfast',
    'south indian tiffin',
  ],
  'North Indian': ['punjabi food', 'north indian food', 'dhaba style', 'rich gravy'],
  Chinese: ['chinese food', 'indo chinese', 'wok tossed', 'chinese dinner'],
  Seafood: ['sea food', 'coastal seafood', 'seafood dinner'],
  Biryani: ['dum biryani', 'biryani please', 'briyani'],
}
function grams(text: string) {
  const result = new Set<string>()
  for (const word of text.split(/\s+/)) {
    if (
      word.length < 3 ||
      [
        'something',
        'food',
        'dinner',
        'meal',
        'please',
        'want',
        'order',
        'khana',
        'under',
        'lunch',
      ].includes(word)
    )
      continue
    const w = ' ' + word + ' '
    for (let i = 0; i < w.length - 2; i++) result.add(w.slice(i, i + 3))
  }
  return result
}
const prototypes = Object.entries(examples).flatMap(([label, phrases]) =>
  phrases.map((s) => ({ label, features: grams(s) }))
)
export function predict(text: string) {
  const tokens = grams(text)
  let best = 0.46,
    cuisine: string | undefined
  for (const example of prototypes) {
    let count = 0
    for (const t of example.features) if (tokens.has(t)) count++
    const score = count / Math.sqrt(example.features.size * tokens.size)
    if (score > best) {
      best = score
      cuisine = example.label
    }
  }
  return cuisine
}
const names = [
  ...new Set([...byDish.values()].map((d) => d.name.split(' (')[0].toLowerCase())),
  'chicken biryani',
  'paneer',
  'biryani',
  'dosa',
  'chicken',
  'fried rice',
  'noodles',
  'prawn',
  'mutton',
  'idli',
  'paratha',
  'salad',
  'fish',
  'vada',
  'brownie',
  'rice',
  'thali',
  'chole',
  'egg',
  'chaat',
].sort((a, b) => b.length - a.length)
const synonyms: Record<string, string> = {
  ek: '1',
  do: '2',
  teen: '3',
  chaar: '4',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  couple: '2',
}
const tens: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
}
export function normalize(raw: string) {
  return raw
    .toLowerCase()
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/[-–_]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\bno more than\b/g, 'at most')
    .replace(/\bground nuts?\b/g, 'groundnut')
    .replace(/\b(?:peanut|groundnut) butter\b/g, 'peanut')
    .replace(/\bchili paneer\b/g, 'chilli paneer')
    .replace(/[!?.]+$/, '')
    .trim()
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|couple|ek|teen|chaar)\b|^do(?= (?:plate|dosa|biryani|paneer|samosa|idli))/g,
      (m) => synonyms[m]
    )
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b(?: ([1-9])\b)?/g,
      (_, word, units) => String(tens[word] + Number(units ?? 0))
    )
    .replace(
      /\b(\d+) (hundred|thousand)(?: (?:and )?(\d{1,2})\b(?!\s*(?:mins?|minutes?|portions?|plates?)))?/g,
      (_, whole, scale, rest) =>
        String(Number(whole) * (scale === 'hundred' ? 100 : 1000) + Number(rest ?? 0))
    )
    .replace(/\bbir(?:i?ya|ya)nis?\b|\bbriyanis?\b/g, 'biryani')
    .replace(/\b(?:veg|vegetable|vegetarian) biryani\b/g, 'veg dum biryani')
    .replace(/\bdosas\b/g, 'dosa')
    .replace(/\bdosai\b/g, 'dosa')
    .replace(/\bpanir\b/g, 'paneer')
}
export function quantity(t: string) {
  const q =
    t.match(
      /\b(?:for|make (?:it|that)|change (?:it )?to|quantity|qty|set to|instead make it)\s*(\d+)\b(?!\s*(?:min|rs|rupees|₹|bucks))/
    ) ??
    t.match(
      /(?:^|\b(?:add|order|want|get|send|give me|mujhe|need)\s+)(\d+)\b(?!\s*(?:min|rs|rupees|₹|bucks|ke|se))/
    ) ??
    t.match(/\b(\d+)\s*(?:plates?|servings?|pieces?|portions?|people|persons?)\b/)
  return q ? Number(q[1]) : /\bdouble\b/.test(t) ? 2 : 1
}
const knownAllergens: Record<string, RegExp> = {
  peanut: /\b(?:peanuts?|groundnuts?|moongfali)\b/,
  tree_nut: /\b(?:tree ?nuts?|almonds?|cashews?|walnuts?|pistachios?|hazelnuts?)\b/,
  dairy: /\b(?:dairy|milk|lactose)\b/,
  shellfish: /\b(?:shellfish|shrimps?|prawns?|crab)\b/,
  egg: /\beggs?\b/,
  gluten: /\b(?:gluten|wheat)\b/,
  soy: /\bsoya?\b/,
  fish: /\bfish\b/,
}
// Read the list after each exclusion, stopping at the next request clause.
// An unsupported ingredient anywhere in a list makes the entire request unverifiable.
function exclusions(t: string) {
  const avoid = new Set<string>()
  let unknown = false
  function record(word: string) {
    if (/^nuts?$/.test(word)) {
      avoid.add('peanut')
      avoid.add('tree_nut')
    } else if (word === 'seafood') {
      avoid.add('fish')
      avoid.add('shellfish')
    } else {
      const found = Object.entries(knownAllergens).find(([, re]) => re.test(word))
      if (found) avoid.add(found[0])
      else if (!['meat', 'spice'].includes(word)) unknown = true
    }
  }
  for (const lead of t.matchAll(
    /\b(?:no|without|avoid|exclude|allergic to|allergy to|intolerant to|bina)\s+/g
  )) {
    let tail = t.slice(lead.index + lead[0].length)
    for (let i = 0; tail; i++) {
      const item = tail.match(/^(?:any )?(tree nuts?|[a-z]+)\b/)
      if (!item) break
      const term = item[1]
      if (
        i &&
        /^(?:i|im|i'm|my|please|can|also|order|get|give|show|find|make|keep|add|swap|change|switch|replace|need|want|just|something|under|in|within|less|budget|below|for|up|at|veg|vegetarian|jain|only|spicy|mild|no|without|avoid|exclude|allergic|not|a|an|the|must|deliver|ready|around|from|it|do|but|quick|fast|with)$/.test(
          term
        )
      )
        break
      record(term)
      const separator = tail
        .slice(item[0].length)
        .match(/^(?:\s*,\s*(?:(?:or|and)\s+)?|\s+(?:and|or|nor|aur|plus)\s+|\s*[/&+]\s*)/)
      if (!separator) break
      tail = tail.slice(item[0].length + separator[0].length)
    }
  }
  for (const [, term] of t.matchAll(/\b(tree nuts?|[a-z]+) (?:free|allergy|intolerance|nahi)\b/g)) {
    if (!/^(?:an|a|my)$/.test(term)) record(term)
  }
  return { avoid: [...avoid], unknown }
}
export function extract(t: string, p: Profile) {
  const f: Filters = {}
  const { avoid, unknown } = exclusions(t)
  if (/\bvegan\b/.test(t)) avoid.push('egg', 'dairy')
  if (/\beggless\b/.test(t)) avoid.push('egg')
  if (avoid.length) f.exclude_allergens = [...new Set(avoid)]
  const currency =
    t.match(
      /(?:under|below|less than|within|up to|upto|budget(?: of| is)?|max(?:imum)?|at most|cheaper than)\s*(?:rs\.?|₹|inr)?\s*(\d+)\b(?!\s*(?:min|minutes?))/
    ) ?? t.match(/(?:₹|rs\.?|inr)\s*(\d+)\b|\b(\d+)\s*(?:rupees|bucks|rs|ke andar|se kam)/)
  if (currency) f.max_price = Number(currency[1] || currency[2])
  const eta = t.match(/(\d+)\s*(?:min(?:ute)?s?|mins?|minute mein)\b/)
  if (eta) f.max_eta = Number(eta[1])
  else if (/\b(quick|fast|jaldi|asap)\b/.test(t)) f.max_eta = 30
  const rating = t.match(/(?:rating|rated|above)\s*(\d(?:\.\d)?)|(\d(?:\.\d)?)\s*(?:\+|stars?)/)
  if (rating) f.min_rating = Number(rating[1] || rating[2])
  if (/\bjain\b/.test(t)) f.diet = 'jain'
  else if (
    /\b(veg|vegetarian|veggie|shakahari|vegan|pure veg|no meat)\b/.test(
      t.replace(/non ?veg(?:etarian)?/g, '')
    )
  )
    f.diet = 'veg'
  else if (/\beggetarian\b/.test(t)) f.diet = 'eggetarian'
  if (/mild|less spicy|not spicy|no spice|kam teekha|kam tikha|low spice|non spicy/.test(t))
    f.max_spice = 2
  else if (/\b(spicy|hot|teekha|tikha|teekhi|tikhi|masaledar)\b/.test(t))
    f.min_spice = /extra spicy|very spicy/.test(t) ? 5 : 4
  const r = restaurants.find((r) => t.includes(r.name.toLowerCase()) || t.includes(r.id.toLowerCase()))
  if (r) f.restaurant_id = r.id
  const pick = r ? t.replace(r.name.toLowerCase(), '') : t
  const food = pick
    .replace(/\b(?:no|without|allergic to|avoid|exclude|bina)\s+(?:tree )?\w+/g, '')
    .replace(/\b\w+ (?:free|allergy)\b/g, '')
    .replace(/\beggetarian\b/g, '')
  const name = names.find((n) => new RegExp('\\b' + n + '\\b').test(food))
  if (name) {
    f.dish_name = name
    const portion = food.match(/\b(regular|combo|special|large)\b/)?.[1]
    const exact = name === 'veg thali' ? 'veg thali (coastal)' : name
    if (
      portion &&
      [...byDish.values()].some((d) => d.name.toLowerCase() === exact + ' (' + portion + ')')
    ) {
      f.dish_name = exact + ' (' + portion + ')'
    }
  }
  const cuisine = [
    'South Indian',
    'North Indian',
    'Desserts',
    'Chinese',
    'Seafood',
    'Street Food',
    'Healthy',
  ].find((c) => food.includes(c.toLowerCase().replace('desserts', 'dessert')))
  if (cuisine) f.cuisine = cuisine
  else if (!name && !r && !/jain|vegan/.test(food)) f.cuisine = predict(food)
  const unsupported =
    /\b(pizza|burger|sushi|samosa|sandwich|pasta|soup|coffee|pizza|tacos?|momos?|ice cream|kebab|sweets? from|boba|tea|naan|juice|roti)\b/.test(
      food
    )
  const unknownRestaurant =
    !r && /\bfrom\s+(?!(?:any|an? |the menu|my usual|nearby|here|anywhere)\b)[a-z]/.test(t)
  const mismatch = /\bnon ?veg(?:etarian)?\b/.test(t) && p.diet !== 'nonveg'
  return {
    f,
    unsupported,
    unknownRestaurant,
    unsupportedExclusion: unknown,
    mismatch,
  }
}
export function mergeConstraints(previous: Filters, next: Filters) {
  const merged = { ...previous, ...next }
  merged.exclude_allergens = [
    ...new Set([...(previous.exclude_allergens ?? []), ...(next.exclude_allergens ?? [])]),
  ]
  if (previous.diet === 'jain') merged.diet = 'jain'
  if (previous.diet === 'veg' && next.diet === 'eggetarian') merged.diet = 'veg'
  if (next.max_spice) delete merged.min_spice
  if (next.min_spice) delete merged.max_spice
  return merged
}
