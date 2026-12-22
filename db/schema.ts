import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  id: text().primaryKey(),
  email: text().unique(),
  salt: text(),
  verifier: text(),
  profile: text().notNull(),
  cart: text().notNull().default('[]'),
  share: text().unique(),
  shareUntil: integer(),
  quote: text(),
  context: text().notNull().default('{}'),
  revision: integer().notNull().default(0),
  created: integer().notNull(),
})
export const sessions = sqliteTable(
  'sessions',
  {
    digest: text().primaryKey(),
    owner: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expires: integer().notNull(),
  },
  (s) => [index('session_expiry').on(s.expires)]
)
export const orders = sqliteTable(
  'orders',
  {
    id: text().primaryKey(),
    owner: text()
      .notNull()
      .references(() => users.id),
    snapshot: text().notNull(),
    created: integer().notNull(),
    cancelled: integer(),
  },
  (t) => [index('order_history').on(t.owner, t.created)]
)
export const limits = sqliteTable('limits', {
  key: text().primaryKey(),
  count: integer().notNull(),
  expires: integer().notNull(),
})
