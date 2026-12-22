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
export function normalize(raw: string) {
  return raw
    .toLowerCase()
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/[-–_]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\bchili paneer\b/g, 'chilli paneer')
    .replace(/[!?.]+$/, '')
    .trim()
    .replace(
      /\b(one|two|three|four|five|six|seven|eight|nine|ten|couple|ek|teen|chaar)\b|^do(?= (?:plate|dosa|biryani|paneer|samosa|idli))/g,
      (m) => synonyms[m]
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
export function extract(t: string, p: Profile) {
  const f: Filters = {}
  const listed = t.replace(
    /,\s*(?=(?:peanuts?|groundnuts?|tree nuts?|nuts?|milk|soy|eggs?|gluten|dairy|fish|shellfish|wheat|cashews?|almonds?)\b)/g,
    ' and '
  )
  const negative =
    listed.match(
      /(?:\b(?:no|without|avoid|exclude|allergic to|allergy to|intolerant to|strictly avoid|bina)\s+)[^,.]{1,90}/g
    ) ?? []
  const exclude = [
    ...negative,
    ...(t.match(/(?:tree nuts?|\w+)\s*(?:free|allergy|intoleran\w*|nahi)\b/g) ?? []),
  ].join(' ')
  const avoid = Object.entries(knownAllergens)
    .filter(([, re]) => re.test(exclude))
    .map(([a]) => a)
  if (/\bseafood\b/.test(exclude)) avoid.push('fish', 'shellfish')
  if (/\bnuts?\b/.test(exclude.replace(/\btree nuts?\b/g, ''))) avoid.push('peanut', 'tree_nut')
  if (/\bvegan\b/.test(t)) avoid.push('egg', 'dairy')
  if (/\beggless\b/.test(t)) avoid.push('egg')
  if (avoid.length) f.exclude_allergens = [...new Set(avoid)]
  const currency =
    t.match(
      /(?:under|below|less than|within|up to|upto|budget(?: of)?|max(?:imum)?|at most|cheaper than)\s*(?:rs\.?|₹|inr)?\s*(\d+)\b(?!\s*(?:min|minutes?))/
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
  const unsupportedExclusion =
    /\b(?:no|without|avoid|allergic to|allergy to|intolerant to|exclude|bina) (?!nuts?\b|tree ?nuts?\b|walnuts?\b|pistachios?\b|hazelnuts?\b|seafood\b|peanuts?\b|groundnuts?\b|eggs?\b|(?:soya?|gluten|wheat|dairy|milk|lactose|shellfish|fish|shrimps?|prawns?|crab|almonds?|cashews?|spice|meat|moongfali)\b)\w+/.test(
      t
    )
  // Do not turn an unrecognised "X-free" request into an unrestricted order.
  const unverified = [...t.matchAll(/\b(tree nuts?|[a-z]+) (?:free|allergy|intolerance)\b/g)].some(
    ([, term]) =>
      !Object.values(knownAllergens).some((re) => re.test(term)) &&
      !/^(nuts?|seafood|an|a|my)$/.test(term)
  )
  const mismatch = /\bnon ?veg(?:etarian)?\b/.test(t) && p.diet !== 'nonveg'
  return {
    f,
    unsupported,
    unknownRestaurant,
    unsupportedExclusion: unsupportedExclusion || unverified,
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
