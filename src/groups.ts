import { z } from 'zod'
import { basket, insist, search, conflict, byDish } from './catalog.ts'
import { digest, random, decode, type Row, type State } from './store.ts'
import { Toolbox } from './tools.ts'

/** A short-lived link permits additions only. The host remains the only buyer. */
export async function share(db: D1Database, host: State, end = false) {
  insist(end || host.cart.length, 'EMPTY', 'Start with one dish to choose a kitchen.')
  const token = random() + random()
  const expires = Date.now() + 900000
  const changed = await db
    .prepare(
      'UPDATE users SET share=?,shareUntil=?,quote=NULL,revision=revision+1 WHERE id=? AND revision=?'
    )
    .bind(end ? null : await digest(token), end ? null : expires, host.id, host.revision)
    .run()
  insist(changed.meta.changes, 'STALE', 'Refresh your cart.', 409)
  return end ? { closed: true } : { token, expires }
}
const payload = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  dish_id: z
    .string()
    .regex(/^D\d{4}$/)
    .optional(),
})
export async function contribute(db: D1Database, guest: State, input: unknown) {
  const { token, dish_id } = payload.parse(input)
  const row = await db
    .prepare(
      'SELECT id,profile,revision,cart,context,quote,NULL AS email FROM users WHERE share=? AND shareUntil>?'
    )
    .bind(await digest(token), Date.now())
    .first<Row>()
  insist(row, 'GROUP', 'That invitation is closed or expired.', 404)
  const host = decode(row)
  const current = basket(host.profile, host.cart)
  const kitchen = current.items[0].restaurant_id
  const pool = search(host.profile, {
    ...host.context,
    restaurant_id: kitchen,
    max_price: Math.min(host.profile.budget, host.context.max_price ?? Infinity) - current.total,
  })
  const choices = (pool[0]?.dishes || []).filter((d) => !conflict(d, guest.profile))
  if (dish_id) {
    insist(
      choices.some((d) => d.id === dish_id),
      'CHOICE',
      'This selection no longer fits the group’s preferences or remaining budget.'
    )
    await new Toolbox(db, host).call('add_to_cart', { dish_id, quantity: 1 })
    return { added: byDish.get(dish_id)!.name }
  }
  return { restaurant: current.items[0].restaurant_name, choices }
}
