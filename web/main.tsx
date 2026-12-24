import { useState, useEffect, useRef, useMemo, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Sparkles,
  RefreshCw,
  Timer,
  Flame,
  IceCreamBowl,
  Leaf,
  ChevronDown,
  ShoppingBag,
  ListFilter,
  BadgeIndianRupee,
  Check,
  SendHorizontal,
  Mic,
  Plus,
  Minus,
  X,
  UserRound,
  MapPin,
  SlidersHorizontal,
  MessageCircle,
  Volume2,
  VolumeX,
  SquareTerminal,
  ReceiptText,
  Compass,
  ShieldCheck,
  Truck,
  UsersRound,
  Clock3,
  Star,
  Trash2,
  AudioLines,
  Search,
  RotateCcw,
} from 'lucide-react'
import {
  mount,
  checkMCP,
  events,
  api,
  boot,
  session,
  loadMenu,
  type Home,
  type User,
  type Kitchen,
  type Order,
  type Dish,
  type Turn,
  type Profile,
} from './api'
import { groupOffers, sortLabels, type Sort } from './dish-photo'
import { Checkout } from './checkout'
import { DishPhoto, Brand, Bag, HeroArt } from './art'
const cities = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune']
const diets = { veg: 'Vegetarian', nonveg: 'Non-veg', jain: 'Jain', eggetarian: 'Eggetarian' }
const allergyOptions = ['peanut', 'tree_nut', 'dairy', 'gluten', 'egg', 'soy', 'shellfish', 'fish']
const suggestions = [
  { name: 'Spicy under ₹300', Icon: Flame, color: '#ea5d32', prompt: 'Something spicy under ₹300' },
  { name: 'Under 30 min', Icon: Timer, color: '#178b7f', prompt: 'Order something within 30 minutes' },
  { name: 'Light & healthy', Icon: Leaf, color: '#40954e', prompt: 'A light healthy lunch' },
  { name: 'Something sweet', Icon: IceCreamBowl, color: '#db568d', prompt: 'A dessert please' },
]
function name(d: Dish) {
  return d.name.replace(/ \((Combo|Regular|Large|Special)\)$/, '')
}
const money = (n: number) => '₹' + n.toLocaleString('en-IN')
function Veg({ d }: { d: Dish }) {
  return (
    <span title={d.veg_type} className={'veg ' + d.veg_type}>
      <i />
    </span>
  )
}
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="dialogInner">
        <div className="row between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Preferences({ p, hasCart, save }: { p: Profile; hasCart: boolean; save: (v: object) => void }) {
  const [values, set] = useState<Partial<Profile>>(p),
    a = values.allergens!
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save(values)
      }}
    >
      <div className="pair">
        <label>
          City
          <select
            value={values.city}
            onChange={(e) =>
              set({
                ...values,
                city: e.target.value,
                address: e.target.value + ' centre',
                lat: undefined,
                lng: undefined,
              })
            }
          >
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Budget (₹)
          <input
            required
            min={1}
            max={1000000}
            type="number"
            value={values.budget || ''}
            onChange={(e) => set({ ...values, budget: Number(e.target.value) })}
          />
        </label>
      </div>
      <label>
        Delivery address
        <input
          required
          maxLength={180}
          value={values.address}
          onChange={(e) => set({ ...values, address: e.target.value })}
        />
      </label>
      <details>
        <summary>Delivery coordinates for ETA</summary>
        <p className="small">
          The estimate uses the city centre unless you set both coordinates. Use a sample address for
          this demo.
        </p>
        <div className="pair">
          {(['lat', 'lng'] as const).map((k) => (
            <label key={k}>
              {k === 'lat' ? 'Latitude' : 'Longitude'}
              <input
                type="number"
                step="any"
                value={values[k] ?? ''}
                onChange={(e) =>
                  set({ ...values, [k]: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </label>
          ))}
        </div>
      </details>
      <label>
        Diet
        <select
          value={values.diet}
          onChange={(e) => set({ ...values, diet: e.target.value as Profile['diet'] })}
        >
          {Object.entries(diets).map(([id, v]) => (
            <option key={id} value={id}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <h4>Allergens to avoid</h4>
      <div className="chips">
        {allergyOptions.map((id) => (
          <button
            className={a.includes(id) ? 'selected' : ''}
            type="button"
            key={id}
            aria-pressed={a.includes(id)}
            onClick={() =>
              set({ ...values, allergens: a.includes(id) ? a.filter((x) => x !== id) : [...a, id] })
            }
          >
            {id.replace('_', ' ')}
          </button>
        ))}
      </div>
      <p className="small">
        {hasCart ? 'Saving clears your cart and any pending confirmation. ' : ''}Checks use catalogue
        labels. Kitchen cross-contact is unknown.
      </p>
      <button className="primary wide">Save preferences</button>
    </form>
  )
}
const homeModes = [
  { key: 'recommended', label: 'For you', Icon: Sparkles },
  { key: 'fastest', label: 'Fastest', Icon: Timer },
  { key: 'value', label: 'Lowest price', Icon: BadgeIndianRupee },
] as const

function LoadingCards() {
  return (
    <div className="grid skeleton" role="status" aria-label="Finding dishes near you">
      {[1, 2, 3, 4].map((n) => (
        <div className="dish" key={n}>
          <div />
          <i />
          <i />
        </div>
      ))}
    </div>
  )
}

function App() {
  const [user, setUser] = useState<User>(),
    [menu, setMenu] = useState<{ key: string; rows: Kitchen[] }>(),
    [menuError, setMenuError] = useState(false),
    [attempt, retry] = useState(0),
    [mode, setMode] = useState<keyof Home>('recommended'),
    [sort, setSort] = useState<Sort>('recommended'),
    [visible, setVisible] = useState(12),
    [sameKitchen, withinCart] = useState(false),
    [quick, setQuick] = useState(false)
  const [shareLink, invite] = useState(''),
    [group, join] = useState<{ token: string; restaurant: string; choices: Dish[] }>(),
    [notice, notify] = useState(''),
    [tools, showTools] = useState<string[]>([])
  const [page, go] = useState('Genie'),
    [modal, open] = useState(''),
    [error, warn] = useState(''),
    [busy, working] = useState(false),
    [focus, select] = useState<Dish>()
  const [offers, setOffers] = useState<Dish[]>([])
  const [turns, update] = useState<Turn[]>([]),
    [draft, write] = useState(''),
    [pending, approve] = useState<string>(),
    [voice, talk] = useState(false),
    [listening, listen] = useState(false)
  const [query, search] = useState(''),
    [category, filter] = useState('All'),
    [watch, track] = useState<Order>()
  const end = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    speech = useRef<any>(null)
  const cart = user?.cart,
    p = user?.profile,
    orders = user?.orders ?? [],
    active = orders.find((o) => o.next_update_at)
  const count = cart?.items.reduce((s, d) => s + d.quantity, 0) ?? 0
  const err = (e: unknown) => warn(e instanceof Error ? e.message : 'Unable to connect.')
  const menuKey = user
    ? JSON.stringify([user.profile.city, user.profile.lat, user.profile.lng, user.limits])
    : ''
  const kitchens = menu?.key === menuKey ? menu.rows : undefined
  const [startFailed, failStart] = useState(false)
  async function sync(full = false) {
    if (full) {
      setMenu(undefined)
      failStart(false)
    }
    const next = await boot()
    setUser(next)
  }
  useEffect(() => {
    if (page !== 'Explore' || !menuKey || kitchens) return
    const controller = new AbortController()
    setMenuError(false)
    loadMenu(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setMenu({ key: menuKey, rows })
      })
      .catch(() => {
        if (!controller.signal.aborted) setMenuError(true)
      })
    return () => controller.abort()
  }, [menuKey, kitchens, page, attempt])
  useEffect(() => {
    setVisible(12)
  }, [query, category, sort, sameKitchen, quick, menuKey])
  useEffect(() => {
    sync(true)
      .then(async () => {
        const token = location.hash.match(/^#join=([0-9a-f]{64})$/)?.[1]
        if (token) {
          try {
            join({ token, ...(await api('group', { token })) })
            open('Join group order')
          } catch (error) {
            err(error)
          }
        }
      })
      .catch((e) => {
        failStart(true)
        err(e)
      })
  }, [])
  useEffect(() => {
    if (!shareLink) return
    const timer = setInterval(() => {
      sync().catch(err)
    }, 5000)
    return () => clearInterval(timer)
  }, [shareLink])
  function startGroup() {
    run(async () => {
      const r = await api('share', {})
      approve(undefined)
      invite(location.origin + mount + '/#join=' + r.token)
      notify('')
      open('Invite friends')
    })
  }
  function endGroup() {
    run(async () => {
      await api('share/end', {})
      invite('')
      open('')
      await sync()
    })
  }
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => warn(''), 6800)
    return () => clearTimeout(timer)
  }, [error])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [turns, watch, page])
  useEffect(() => {
    if (!active) {
      return
    }
    const controller = new AbortController()
    events(
      'orders/' + active.order_id + '/events',
      undefined,
      (_, o: Order) => {
        track(o)
        setUser((u) => u && { ...u, orders: u.orders.map((x) => (x.order_id === o.order_id ? o : x)) })
      },
      controller.signal
    ).catch((e) => {
      if (!controller.signal.aborted) err(e)
    })
    return () => controller.abort()
  }, [active?.order_id])
  async function run(job: () => Promise<void>) {
    if (busy) return
    working(true)
    warn('')
    try {
      await job()
    } catch (e) {
      err(e)
    } finally {
      working(false)
    }
  }
  function reset() {
    invite('')
    join(undefined)
    notify('')
    update([])
    approve(undefined)
    track(undefined)
    go('Genie')
    open('')
    clearFilters()
    setMode('recommended')
  }
  function clearFilters() {
    filter('All')
    search('')
    withinCart(false)
    setQuick(false)
    setSort('recommended')
    setVisible(12)
  }
  function navigate(next: string) {
    go(next)
    if (next === 'Orders') sync().catch(err)
    if (next === 'Explore') {
      clearFilters()
      setSort(mode)
    }
    window.scrollTo(0, 0)
  }
  function send(message: string) {
    const value = message.trim()
    if (!value || busy || !user) return
    const turn: Turn = { message: value, text: '', events: [] }
    const refresh = () => update([...turns, { ...turn }])
    open('')
    go('Genie')
    write('')
    refresh()
    approve(undefined)
    run(async () => {
      try {
        await events('chat', { message: value, confirmation_id: pending }, (event, data) => {
          if (event === 'tool') {
            if (data.phase === 'start') turn.events.push(data)
            else Object.assign(turn.events.at(-1)!, data)
          }
          if (event === 'text') turn.text += data
          if (event === 'done') {
            Object.assign(turn, data)
            setUser((u) => u && { ...u, cart: data.cart, limits: data.limits ?? u.limits })
            approve(data.preview?.confirmation_id)
            if (data.order) track(data.order)
            if (data.preview || !data.cart.items.length) invite('')
            if (voice && 'speechSynthesis' in window) {
              speechSynthesis.cancel()
              const u = new SpeechSynthesisUtterance(data.text)
              u.lang = 'en-IN'
              speechSynthesis.speak(u)
            }
          }
          refresh()
        })
        if (!turn.kind) throw new Error('Connection interrupted. Please review your cart.')
      } catch (e) {
        turn.text = (e as Error).message
        refresh()
      }
      // The stream carries a complete cart. Refresh history only when it can change.
      if (!turn.kind || turn.order || turn.kind === 'placed') await sync()
    })
  }
  function edit(d: Dish, quantity = 1, mode = 'add') {
    run(async () => {
      const next = await api('cart', { dish_id: d.id, quantity, mode })
      setUser((u) => u && { ...u, cart: next })
      approve(undefined)
      if (!next.items.length) {
        invite('')
        await sync()
      }
      if (modal === 'Dish') open('')
    })
  }
  function account(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    run(async () => {
      session((await api(modal === 'Sign up' ? 'signup' : 'login', { ...fields, profile: p })).token)
      reset()
      await sync(true)
    })
  }
  function mic() {
    if (listening) {
      speech.current?.stop()
      return
    }
    const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!Speech) {
      warn('Speech recognition is unavailable here. Try Chrome or type your request.')
      return
    }
    const rec = (speech.current = new Speech())
    rec.lang = 'en-IN'
    rec.interimResults = false
    rec.onresult = (e: any) => {
      write(e.results[0][0].transcript)
      input.current?.focus()
    }
    rec.onerror = () => warn('Microphone unavailable. Check permission or type your request.')
    rec.onend = () => listen(false)
    rec.start()
    listen(true)
  }
  function cancel(o: Order) {
    run(async () => {
      const next = await api('orders/' + o.order_id + '/cancel', {})
      track(next)
      await sync()
    })
  }
  const cuisines = useMemo(() => [...new Set(kitchens?.map((r) => r.cuisine) ?? [])], [kitchens])
  const featured = user?.home?.[mode] ?? []
  const kitchen = cart?.items[0]?.restaurant_id
  const remaining = (user?.limits.budget ?? 0) - (cart?.total ?? 0)
  const results = useMemo(() => {
    if (page !== 'Explore' || !kitchens) return []
    const tokens = query.trim().toLowerCase().split(/\s+/)
    const matching = kitchens
      .filter((r) => category === 'All' || r.cuisine === category)
      .flatMap((r) => r.dishes)
      .filter((d) => {
        if (quick && d.eta_minutes > 30) return false
        if (sameKitchen && kitchen && (d.restaurant_id !== kitchen || d.price > remaining)) return false
        const text = [d.name, d.restaurant_name, d.cuisine].join(' ').toLowerCase()
        return tokens.every((term) => text.includes(term))
      })
    return groupOffers(matching, cart?.items ?? [], sort)
  }, [kitchens, page, query, category, sort, cart, quick, sameKitchen, kitchen, remaining])
  const greeting = useMemo(() => {
    const hour = new Date(Date.now() + 330 * 60_000).getUTCHours()
    return hour < 5
      ? 'Hi, I’m Genie'
      : hour < 12
        ? 'Good morning'
        : hour < 17
          ? 'Good afternoon'
          : 'Good evening'
  }, [])
  function show(d: Dish, choices: Dish[] = [d]) {
    setOffers(choices)
    select(d)
    open('Dish')
  }
  function card(d: Dish, choices: Dish[] = [d]) {
    const line = cart?.items.find((i) => i.id === d.id)
    const conflict = !!kitchen && (kitchen !== d.restaurant_id || d.price > remaining)
    const portion = d.name.match(/\((Combo|Regular|Large|Special)\)$/)?.[1]
    return (
      <article className="dish" key={d.id}>
        <button className="detail" onClick={() => show(d, choices)}>
          <div className="photo">
            <DishPhoto dish={d} eager={page === 'Genie'} />
            {portion && <span className="portion">{portion}</span>}
            <span className="rating">
              <Star size={13} fill="#ffb425" color="#ffb425" />
              {d.rating.toFixed(1)}
            </span>
          </div>
          <div className="dishInfo">
            <div className="dishTitle">
              <Veg d={d} />
              <strong>{name(d)}</strong>
            </div>
            <div className="sub">{d.restaurant_name}</div>
            {choices.length > 1 && (
              <div className="otherKitchens">
                +{choices.length - 1} more {choices.length === 2 ? 'restaurant' : 'restaurants'}
              </div>
            )}
            <div className="price">
              <b>{money(d.price)}</b>
              <span>
                <Clock3 />
                {d.eta_minutes} min
              </span>
            </div>
          </div>
        </button>
        {line ? (
          stepper(line)
        ) : (
          <button
            className="plus"
            disabled={busy}
            aria-label={(conflict ? 'View ' : 'Add ') + d.name}
            onClick={() => (conflict ? show(d, choices) : edit(d))}
          >
            {conflict ? <Search size={17} /> : <Plus />}
          </button>
        )}
      </article>
    )
  }
  function stepper(d: NonNullable<typeof cart>['items'][number]) {
    return (
      <div className="step">
        <button
          disabled={busy}
          onClick={() => edit(d, d.quantity - 1, 'set')}
          aria-label={'Remove one ' + d.name}
        >
          {d.quantity === 1 ? <Trash2 /> : <Minus />}
        </button>
        <b>{d.quantity}</b>
        <button
          disabled={busy || d.price > remaining || d.quantity >= 100}
          title={
            d.price > remaining
              ? 'Another portion would exceed your budget'
              : d.quantity >= 100
                ? 'Maximum of 100 portions'
                : 'Add one portion'
          }
          onClick={() => edit(d, d.quantity + 1, 'set')}
          aria-label={'Add one ' + d.name}
        >
          <Plus />
        </button>
      </div>
    )
  }
  const composer = (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault()
        send(draft)
      }}
    >
      <Sparkles className="wand" />
      <input
        ref={input}
        aria-label="Ask Genie"
        placeholder={listening ? 'Listening…' : 'Ask Genie what to eat…'}
        maxLength={600}
        value={draft}
        onChange={(e) => write(e.target.value)}
      />
      <button
        aria-label="Voice input"
        type="button"
        className={'icon ' + (listening ? 'live' : '')}
        onClick={mic}
      >
        {listening ? <AudioLines /> : <Mic />}
      </button>
      <button disabled={busy || !user || !draft.trim()} className="send" aria-label="Send message">
        <SendHorizontal size={21} />
      </button>
    </form>
  )
  function orderView(o: Order) {
    const phases = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
    return (
      <section key={o.order_id} className="order">
        <div className="row between">
          <b className="row">
            <Truck />
            {o.status.replaceAll('_', ' ').toLowerCase()}
          </b>
          <b>{money(o.cart.total)}</b>
        </div>
        {o.status !== 'CANCELLED' && (
          <div className="timeline">
            {phases.map((s, i) => (
              <i key={s} className={i <= phases.indexOf(o.status) ? 'done' : ''} />
            ))}
          </div>
        )}
        <p>{o.cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ')}</p>
        <span className="sub">
          {o.cart.items[0].restaurant_name} · {o.order_id}
        </span>
        {o.can_cancel && (
          <button className="link" disabled={busy} onClick={() => cancel(o)}>
            Cancel order
          </button>
        )}
      </section>
    )
  }
  const panel = (
    <>
      <section className="cart panel">
        <div className="row between cartTitle">
          <h2 className="row">
            <ShoppingBag />
            Your cart
          </h2>
          <span className="count">
            {count} {count === 1 ? 'item' : 'items'}
          </span>
        </div>
        {!count ? (
          <div className="empty">
            <Bag />
            <h3>Your cart is empty</h3>
            <p>Ask Genie for a suggestion or add a dish to get started.</p>
          </div>
        ) : (
          <>
            <div className="cartBody">
              <h4>{cart!.items[0].restaurant_name}</h4>
              {cart!.items.map((d) => (
                <div className="line" key={d.id}>
                  <DishPhoto dish={d} small />
                  <span>
                    <strong>
                      <Veg d={d} /> {d.name}
                    </strong>
                    <small>{money(d.subtotal)}</small>
                  </span>
                  {stepper(d)}
                </div>
              ))}
              <div className="row between total">
                <span>Total</span>
                {money(cart!.total)}
              </div>
              <div className="budgetTrack">
                <div className="row between">
                  <span>
                    {remaining < 0 ? 'Over budget by ' + money(-remaining) : money(remaining) + ' left'}
                  </span>
                  <span>{money(user!.limits.budget)} limit</span>
                </div>
                <progress aria-label="Budget used" max={user!.limits.budget || 1} value={cart!.total} />
              </div>
              <p className="sub">
                {cart!.eta_minutes} min · {cart!.address}
              </p>
              <button disabled={busy} className="primary wide" onClick={() => send('Review my cart')}>
                Review order
              </button>
              <button
                className="link clear row"
                disabled={busy}
                onClick={() => (shareLink ? open('Invite friends') : startGroup())}
              >
                <UsersRound size={17} />
                {shareLink ? 'Manage group' : 'Invite friends'}
              </button>
              <button className="link clear" disabled={busy} onClick={() => send('Clear cart')}>
                Clear cart
              </button>
            </div>
          </>
        )}
      </section>
      <section className="prefs panel">
        <div className="row between">
          <h3 className="row">
            <SlidersHorizontal />
            Preferences
          </h3>
          <button className="link" onClick={() => open('Preferences')}>
            Edit
          </button>
        </div>
        {user?.limits && (
          <div className="values">
            <span>
              <Leaf />
              {diets[user.limits.diet]}
            </span>
            <span>{money(user.limits.budget)} budget</span>
            {user.limits.max_eta !== undefined && <span>Within {user.limits.max_eta} min</span>}
            {user.limits.allergens.map((a) => (
              <span key={a}>No {a.replace('_', ' ')}</span>
            ))}
          </div>
        )}
        <div className="shield">
          <ShieldCheck />
          {user &&
          (user.limits.budget < user.profile.budget ||
            user.limits.diet !== user.profile.diet ||
            user.limits.max_eta !== undefined ||
            user.limits.allergens.length > user.profile.allergens.length)
            ? 'Chat limits apply to this cart. Your saved profile stays the same.'
            : 'Genie checks your diet and allergens before adding dishes.'}
        </div>
      </section>
    </>
  )
  const nav = ['Genie', 'Explore', 'Orders']
  return (
    <>
      <header>
        <div className="shell top">
          <button className="brand" onClick={() => navigate('Genie')}>
            <Brand />
            <span>
              Twiggy <em>Genie</em>
            </span>
          </button>
          <nav>
            {nav.map((n, i) => {
              const Icon = [MessageCircle, Compass, ReceiptText][i]
              return (
                <button
                  aria-current={page === n ? 'page' : undefined}
                  className={page === n ? 'active' : ''}
                  key={n}
                  onClick={() => navigate(n)}
                >
                  <Icon />
                  {i === 0 ? 'Genie chat' : n}
                </button>
              )
            })}
          </nav>
          <div className="row user">
            <button className="row city" disabled={!user} onClick={() => open('Preferences')}>
              <MapPin />
              {p?.city || 'Bengaluru'}
              <ChevronDown />
            </button>
            <button
              className="icon mobileCart"
              aria-label={'Cart, ' + count + ' items'}
              onClick={() => open('Cart')}
            >
              <ShoppingBag size={20} />
              {count > 0 && <b>{count}</b>}
            </button>
            <button className="icon avatar" aria-label="Account" onClick={() => open('Account')}>
              {user?.email ? user.email[0].toUpperCase() : <UserRound />}
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        <div className="content">
          {page === 'Genie' && !turns.length && (
            <>
              <section className="hero">
                <HeroArt />
                <div className="intro">
                  <div className="hello">
                    <Sparkles size={18} fill="currentColor" />
                    {greeting}
                  </div>
                  <h1>
                    What are you
                    <br />
                    <em>craving today?</em>
                  </h1>
                  <p>Tell me your taste, budget or delivery time.</p>
                </div>
                {composer}
              </section>
              <div className="suggestions">
                {suggestions.map(({ name, Icon, prompt, color }) => (
                  <button key={name} disabled={!user || busy} onClick={() => send(prompt)}>
                    <Icon color={color} />
                    {name}
                  </button>
                ))}
              </div>
              {active && orderView(active)}
              <section className="picks" aria-label="Dish recommendations">
                <div className="pickHeading">
                  <h2>Genie’s picks</h2>
                  <div className="pickModes" role="group" aria-label="Choose recommendations">
                    {homeModes.map(({ key, label, Icon }) => (
                      <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
                        <Icon size={16} />
                        {label}
                      </button>
                    ))}
                  </div>
                  <button className="link" onClick={() => navigate('Explore')}>
                    View all
                  </button>
                </div>
                {startFailed ? (
                  <div className="noResults" role="alert">
                    <p>Couldn’t load your meal suggestions.</p>
                    <button className="link" onClick={() => sync(true).catch(() => failStart(true))}>
                      Try again
                    </button>
                  </div>
                ) : !user ? (
                  <LoadingCards />
                ) : featured.length ? (
                  <div className="grid">{featured.map((d) => card(d))}</div>
                ) : (
                  <div className="noResults">
                    <p>No dishes match these preferences.</p>
                    <button className="link" onClick={() => open('Preferences')}>
                      Edit preferences
                    </button>
                  </div>
                )}
              </section>
              {orders.some((o) => o.status !== 'CANCELLED') && (
                <button className="usual row" onClick={() => send('My usual')}>
                  <RotateCcw />
                  Order my usual
                </button>
              )}
            </>
          )}
          {page === 'Genie' && turns.length > 0 && (
            <section className="conversation panel">
              <div className="chatTop row between">
                <h2 className="row">
                  <Brand size={32} />
                  Genie
                </h2>
                <div className="row">
                  <button
                    className="icon"
                    aria-label="Speak replies"
                    aria-pressed={voice}
                    onClick={() => {
                      if (!('speechSynthesis' in window)) return warn('Voice output is unavailable.')
                      speechSynthesis.cancel()
                      talk(!voice)
                    }}
                  >
                    {voice ? <Volume2 /> : <VolumeX />}
                  </button>
                  <button
                    className="link row"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api('chat/new', {})
                        approve(undefined)
                        await sync()
                        track(undefined)
                        update([])
                      })
                    }
                  >
                    <RefreshCw />
                    New chat
                  </button>
                </div>
              </div>
              <div className="messages" aria-live="polite">
                {turns.map((t, i) => (
                  <div key={i} className="turn">
                    <div className="mine">{t.message}</div>
                    <div className="reply">
                      <Brand size={30} />
                      <div>
                        {t.events.length > 0 && (
                          <details className="trace">
                            <summary>
                              <SquareTerminal size={15} />
                              {t.events.length} tool {t.events.length === 1 ? 'call' : 'calls'} ·{' '}
                              {t.events.at(-1)!.name.replaceAll('_', ' ')}
                              <ChevronDown size={15} />
                            </summary>
                            {t.events.map((e, j) => (
                              <div key={j}>
                                <b>{e.name}</b> · {e.phase} {e.ms !== undefined ? e.ms + ' ms' : ''}
                                <code>{JSON.stringify(e.args)}</code>
                              </div>
                            ))}
                          </details>
                        )}
                        {t.preview && t.limits && pending === t.preview.confirmation_id ? (
                          <Checkout
                            key={pending}
                            preview={t.preview}
                            limits={t.limits}
                            send={send}
                            busy={busy}
                            second={t.kind === 'second'}
                            text={t.text}
                          />
                        ) : t.preview ? (
                          <div className="pastPreview">
                            <span>Previous preview · Inactive</span>
                            {t.preview.cart.items.map((d) => d.quantity + ' × ' + d.name).join(', ')}
                            {' · '}
                            {money(t.preview.cart.total)}
                          </div>
                        ) : (
                          <div>{t.text || 'Thinking…'}</div>
                        )}
                        {t.options?.map((d, index) => (
                          <button className="option" key={d.id} onClick={() => show(d)}>
                            <DishPhoto dish={d} small />
                            <span>
                              {index + 1}. {d.name} · {money(d.price)} · {d.eta_minutes} min
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
                {watch && orderView(watch)}
                <div ref={end} />
              </div>
              {composer}
            </section>
          )}
          {page === 'Explore' && (
            <section>
              <div className="exploreTitle row between">
                <h2>Explore {p?.city}</h2>
                <label className="sortBy">
                  <ListFilter size={17} />
                  <select
                    aria-label="Sort dishes"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as Sort)}
                  >
                    {Object.entries(sortLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </label>
              </div>
              <div className="search">
                <Search />
                <input
                  aria-label="Search"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder="Search dishes, cuisines or restaurants"
                />
                {query && (
                  <button className="icon" aria-label="Clear search" onClick={() => search('')}>
                    <X size={17} />
                  </button>
                )}
              </div>
              <div className="chips" role="group" aria-label="Cuisine">
                {['All', ...cuisines].map((c) => (
                  <button
                    key={c}
                    aria-pressed={c === category}
                    className={c === category ? 'selected' : ''}
                    onClick={() => filter(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="browseTools">
                <button aria-pressed={quick} onClick={() => setQuick(!quick)}>
                  {quick ? <Check size={16} /> : <Timer size={16} />}30 min or less
                </button>
                {!!kitchen && (
                  <button aria-pressed={sameKitchen} onClick={() => withinCart(!sameKitchen)}>
                    {sameKitchen ? <Check size={16} /> : <ShoppingBag size={16} />}Fits my cart
                  </button>
                )}
                {kitchens && (
                  <span role="status">
                    {results.length} {results.length === 1 ? 'dish' : 'dishes'}
                  </span>
                )}
              </div>
              {!kitchens ? (
                menuError ? (
                  <div className="noResults">
                    <p>Menu unavailable.</p>
                    <button className="link" onClick={() => retry((n) => n + 1)}>
                      Retry menu
                    </button>
                  </div>
                ) : (
                  <LoadingCards />
                )
              ) : results.length ? (
                <>
                  <div className="grid">
                    {results.slice(0, visible).map((choices) => card(choices[0], choices))}
                  </div>
                  {visible < results.length && (
                    <button className="outline moreDishes" onClick={() => setVisible((n) => n + 12)}>
                      Show more dishes · {results.length - visible} left
                    </button>
                  )}
                </>
              ) : (
                <div className="noResults">
                  <Search size={26} />
                  <h3>No matching dishes</h3>
                  <p>
                    {sameKitchen && kitchen && remaining >= 0
                      ? `No matches from ${cart!.items[0].restaurant_name} with ${money(remaining)} left and these filters.`
                      : remaining < 0
                        ? `Your cart is ${money(-remaining)} over budget. Remove a portion to make room.`
                        : 'Try another search or clear your filters.'}
                  </p>
                  <button className="link" onClick={clearFilters}>
                    Clear filters
                  </button>
                  <button className="link" onClick={() => open('Preferences')}>
                    Edit preferences
                  </button>
                </div>
              )}
            </section>
          )}
          {page === 'Orders' && (
            <section>
              <div className="row between">
                <h2>Your orders</h2>
                <button className="link" onClick={() => sync().catch(err)}>
                  Refresh
                </button>
              </div>
              {orders.length ? (
                orders.map(orderView)
              ) : (
                <div className="empty panel">
                  <Bag />
                  <h3>No orders yet</h3>
                  <button className="link" onClick={() => navigate('Explore')}>
                    Explore dishes
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
        <aside>{panel}</aside>
      </main>
      <footer className="shell">
        Simulated orders only · No payments or real deliveries · Illustrative food photos
      </footer>
      {modal && (
        <Modal title={modal} close={() => open('')}>
          {modal === 'Cart' && panel}
          {modal === 'Invite friends' && (
            <div className="account">
              <p>
                Anyone with this link can add dishes from this kitchen within your budget. Only you can
                place the order. The link expires in 15 minutes or when you preview the order.
              </p>
              <input
                aria-label="Invitation link"
                readOnly
                value={shareLink}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                className="primary wide"
                onClick={() =>
                  navigator.clipboard
                    ? navigator.clipboard
                        .writeText(shareLink)
                        .then(() => notify('Copied'))
                        .catch(() => notify('Select and copy the link above.'))
                    : notify('Select and copy the link above.')
                }
              >
                {notice || 'Copy link'}
              </button>
              <button className="outline wide" onClick={endGroup}>
                Stop sharing
              </button>
            </div>
          )}
          {modal === 'Join group order' && group && (
            <>
              <p>
                {group.restaurant} · Pick a dish to add to your friend’s order. The host reviews and pays
                in the simulation.
              </p>
              {!group.choices.length && (
                <p>No more dishes fit both profiles and the remaining budget.</p>
              )}
              {group.choices.map((d) => (
                <button
                  key={d.id}
                  className="option wide"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api('group', { token: group.token, dish_id: d.id })
                      notify(d.name + ' added to the group order.')
                      open('Added')
                      history.replaceState(null, '', location.pathname)
                    })
                  }
                >
                  <DishPhoto dish={d} small />
                  <span>
                    <Veg d={d} /> {d.name} · {money(d.price)}
                  </span>
                </button>
              ))}
            </>
          )}
          {modal === 'Added' && <p>{notice}</p>}
          {modal === 'MCP connection' && (
            <>
              <p>Streamable HTTP · {tools.length} tools available</p>
              <code className="endpoint">
                {location.origin}
                {mount}/mcp
              </code>
              <p className="small">
                Use a fresh bearer token from POST {mount}/api/eval/token. See the README for an example.
              </p>
              {tools.map((t) => (
                <p key={t}>{t}</p>
              ))}
            </>
          )}
          {modal === 'Preferences' && p && (
            <Preferences
              p={p}
              hasCart={!!count}
              save={(v) =>
                run(async () => {
                  await api('profile', v, 'PUT')
                  reset()
                  await sync(true)
                })
              }
            />
          )}
          {modal === 'Dish' && focus && (
            <div className="focus">
              <div className="photo">
                <DishPhoto dish={focus} eager />
              </div>
              <h2>
                <Veg d={focus} /> {focus.name}
              </h2>
              {offers.length > 1 && (
                <label>
                  Choose restaurant
                  <select
                    value={focus.id}
                    onChange={(e) => select(offers.find((d) => d.id === e.target.value))}
                  >
                    {offers.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.restaurant_name} · {money(o.price)} · {o.eta_minutes} min
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p>
                {focus.restaurant_name} · {focus.rating} stars · {focus.eta_minutes} min
              </p>
              <p>
                Spice {focus.spice_level}/5 · {focus.jain_friendly ? 'Jain friendly' : focus.veg_type}
              </p>
              <p>
                Listed allergens · {focus.allergens.join(', ').replaceAll('_', ' ') || 'None listed'}
              </p>
              {kitchen && (kitchen !== focus.restaurant_id || focus.price > remaining) ? (
                <>
                  <p className="cartNotice">
                    {kitchen !== focus.restaurant_id
                      ? 'Your cart is with ' +
                        cart!.items[0].restaurant_name +
                        '. Only one restaurant can prepare an order.'
                      : 'You have ' + money(Math.max(0, remaining)) + ' left for this order.'}
                  </p>
                  <button
                    className="primary wide"
                    onClick={() => {
                      open('')
                      navigate('Explore')
                      withinCart(true)
                    }}
                  >
                    Find dishes that fit my cart
                  </button>
                </>
              ) : (
                <button className="primary wide" disabled={busy} onClick={() => edit(focus)}>
                  Add to cart · {money(focus.price)}
                </button>
              )}
            </div>
          )}
          {modal === 'Account' && (
            <div className="account">
              <p>
                {user?.email ||
                  'Guest session · Sign up to keep your preferences and order history across visits.'}
              </p>
              <button className="outline wide" onClick={() => open('Preferences')}>
                Edit preferences
              </button>
              <button
                className="outline wide"
                onClick={() =>
                  run(async () => {
                    showTools(await checkMCP())
                    open('MCP connection')
                  })
                }
              >
                Check MCP connection
              </button>
              {user?.email ? (
                <button
                  className="primary wide"
                  onClick={() =>
                    run(async () => {
                      await api('logout', {})
                      session()
                      reset()
                      await sync(true)
                    })
                  }
                >
                  Sign out
                </button>
              ) : (
                <>
                  <button className="primary wide" onClick={() => open('Sign up')}>
                    Sign up
                  </button>
                  <button className="outline wide" onClick={() => open('Sign in')}>
                    Sign in
                  </button>
                </>
              )}
            </div>
          )}
          {['Sign up', 'Sign in'].includes(modal) && (
            <form onSubmit={account}>
              <label>
                Email
                <input type="email" name="email" autoComplete="email" required />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  minLength={10}
                  maxLength={128}
                  required
                  placeholder="At least 10 characters"
                  autoComplete={modal === 'Sign up' ? 'new-password' : 'current-password'}
                />
              </label>
              <p className="small">
                A new account uses your current preferences and starts with an empty cart. Guest orders
                stay in the guest session.
              </p>
              <button disabled={busy} className="primary wide">
                {modal}
              </button>
            </form>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Modal>
      )}
      {error && !modal && (
        <button className="toast" role="alert" onClick={() => warn('')}>
          {error}
          <X size={17} />
        </button>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
