import { base, request } from './http.mjs'

// A unique account prevents one reviewer from inheriting another reviewer's cart.
const email = 'demo-' + crypto.randomUUID() + '@example.org'
const password = crypto.randomUUID()
const profile = { city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 500 }
const { token } = await request('/api/signup', null, { email, password, profile })
await request('/api/logout', token, {})
const second = await request('/api/login', null, { email, password })
await request('/api/logout', second.token, {})
console.log('Test account at', base)
console.log('Email', email)
console.log('Password', password)
