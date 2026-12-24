import { useEffect, useState } from 'react'
import { Clock3, MapPin, ShieldCheck, Timer, Flame, BadgeIndianRupee, Shuffle } from 'lucide-react'
import { DishPhoto } from './art'
import type { Turn, Limits } from './api'

type Props = {
  preview: NonNullable<Turn['preview']>
  limits: Limits
  second: boolean
  busy: boolean
  send: (message: string) => void
  text: string
}

const money = (n: number) => '₹' + n.toLocaleString('en-IN')
const diets = { veg: 'Vegetarian', nonveg: 'Non-veg', jain: 'Jain', eggetarian: 'Eggetarian' }

export function Checkout({ preview, limits, second, busy, send, text }: Props) {
  const { cart, expires_at } = preview
  const remaining = () => Math.max(0, Math.ceil((expires_at - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    const id = setInterval(() => {
      const next = remaining()
      setSeconds(next)
      if (!next) clearInterval(id)
    }, 1000)
    return () => clearInterval(id)
  }, [expires_at])
  const first = cart.items[0]
  const excluded = limits.allergens.map((a) => a.replaceAll('_', ' ')).join(', ')
  const note = text.match(/^Spice level changed[^.]+\./)?.[0]
  return (
    <section className="checkout" aria-label="Review your order">
      <div className="checkoutIntro">
        <strong>{second ? 'Confirm again' : 'Order preview'}</strong>
        <span className={seconds < 30 ? 'due' : ''} aria-live="off">
          <Timer size={15} />
          {seconds
            ? 'Expires in ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
            : 'Expired'}
        </span>
      </div>
      {note && <p className="changeNote">{note}</p>}
      {cart.items.map((d) => (
        <div key={d.id} className="checkoutItem">
          <DishPhoto small eager dish={d} />
          <div>
            <strong>
              {d.quantity} × {d.name}
            </strong>
            <small>
              {d.restaurant_name} · Spice {d.spice_level}/5
            </small>
          </div>
          <b>{money(d.subtotal)}</b>
        </div>
      ))}
      <div className="deliveryInfo">
        <span>
          <Clock3 size={16} />
          {cart.eta_minutes} min{limits.max_eta !== undefined ? ' of ' + limits.max_eta + ' min' : ''}
        </span>
        <span>
          <MapPin size={16} />
          {cart.address}
        </span>
      </div>
      <div className="checkoutTotal">
        Total <strong>{money(cart.total)}</strong>
      </div>
      <div className="reviewLimits" role="group" aria-label="Checks for this preview">
        <ShieldCheck size={17} aria-hidden="true" />
        <div>
          <b>
            {money(limits.budget - cart.total)} left of {money(limits.budget)}
          </b>{' '}
          · {diets[limits.diet]}
          {excluded && <div>Excluded by menu tags · {excluded}</div>}
        </div>
      </div>
      {cart.total > 2000 && (
        <p className="doubleCheck">
          {second
            ? 'Step 2 of 2. Confirm once more to place this order.'
            : 'Step 1 of 2. Orders above ₹2,000 need a second confirmation.'}
        </p>
      )}
      {!seconds ? (
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => send('Review my cart')}>
            Refresh preview
          </button>
          <span className="sub">Your cart is unchanged.</span>
        </div>
      ) : (
        <>
          {!second && cart.items.length === 1 && (
            <div className="tune" role="group" aria-label="Adjust this recommendation">
              <button disabled={busy} onClick={() => send('Cheaper')}>
                <BadgeIndianRupee />
                Lower price
              </button>
              <button disabled={busy} onClick={() => send('Faster')}>
                <Timer />
                Faster delivery
              </button>
              {first.spice_level > 0 && (
                <button disabled={busy} onClick={() => send('Less spicy')}>
                  <Flame />
                  Less spicy
                </button>
              )}
              <button disabled={busy} onClick={() => send('Another dish')}>
                <Shuffle />
                Different dish
              </button>
            </div>
          )}
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => send('Yes')}>
              {second
                ? 'Yes, confirm again'
                : text.includes('Haan ya nahi')
                  ? 'Haan, place order'
                  : 'Yes, place order'}
            </button>
            <button className="link" disabled={busy} onClick={() => send('No')}>
              No, keep cart
            </button>
          </div>
        </>
      )}
    </section>
  )
}
