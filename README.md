# Twiggy Genie

[Live demo](https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie) · [MCP setup](https://github.com/Ganii1729/twiggy-genie#how-i-connect-an-mcp-client) · [Local setup](https://github.com/Ganii1729/twiggy-genie#how-i-run-the-project-locally) · [Architecture](https://github.com/Ganii1729/twiggy-genie/blob/main/ARCHITECTURE.md) · [Live evaluation](https://github.com/Ganii1729/twiggy-genie/blob/main/eval-live.json) · [Local evaluation](https://github.com/Ganii1729/twiggy-genie/blob/main/eval-results.json)

I built Twiggy Genie to order food from a chat window. I can use my own web app or connect an assistant through the Model Context Protocol (MCP). Either way, when I say “make it two”, I expect Genie to remember my budget as well as my dish.

Here’s a conversation I tested with the default Bengaluru profile.

| What I typed | What Genie did |
| --- | --- |
| “Order something spicy under ₹300 in 30 minutes, no peanuts, vegetarian” | Found a Mysore Masala Dosa (Regular) from Sweet Corner 85 for **₹272** with an **18-minute ETA**. It showed me the cart and asked for confirmation. |
| “Make it two” | Two dosas would cost ₹544. Genie explained that this exceeded my ₹300 limit and left the cart unchanged. |
| “Show my cart” | Showed the original ₹272 cart and waited for my approval. |

I can expand the tool trace to see how Genie chose the dish. Once I say **yes** to the current preview, I can follow the order in the same chat. All payments and deliveries are simulated.

## Test access and feature status

**Guest access** works from the [public demo](https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie) without an account. A new private window starts with an empty cart. For external testing, I keep the full base URL, including `/genie`, when appending `/api/eval/token` and `/mcp`. The host reserves the bare domain’s `/mcp` for its own sign-in.

**Test login** is different for every reviewer. After `npm ci`, I run these commands in PowerShell to create a disposable account and check that sign-in works. I use the printed email and password in the account menu. The script logs out both test sessions and keeps credentials out of Git. I use synthetic details only.

```powershell
$env:BASE_URL = 'https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie'
npm run demo:login
Remove-Item Env:BASE_URL
```

| Area | What works | Limit to keep in mind |
| --- | --- | --- |
| M1 · Accounts | Sign-up, sign-in, guest mode, address and saved restrictions | I use a one-day session for guests. |
| M2 · Commerce | Search, menus, cart changes and all five delivery stages | Orders are simulated and each cart uses one kitchen. |
| M3 · MCP | Eight typed tools with per-user bearer tokens | Use the full demo base above. My standalone Worker also serves the exact root routes. |
| M4 · Genie | Streaming chat, numbered choices, follow-up edits and explicit approvals | My planner uses rules and phrase matching. Unfamiliar wording can fail. |
| M5 · Guardrails | Diet, exclusions, budget, cart revisions and two approvals above ₹2,000 | I can check only the ingredient information available in the dataset. |
| M6 · Evals | All 40 supplied cases and a separate 15-case SDK suite | I count an unfilled order as a miss when fulfilment was expected. |
| G1–G3 | Tool traces, “my usual” and live status updates in chat | Reordering uses the most recent non-cancelled order. |
| Extras | Voice input and playback, common Hinglish phrases, shared carts and time-based suggestions | Speech support varies by browser. |

## How I built it

I used React for the chat and live cart, TypeScript for the ordering logic, and a Cloudflare Worker with D1 for the API and account data. I loaded **120 restaurants and 3,000 dishes** across Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune from the supplied catalogue.

To keep checkout consistent across clients, I put the eight ordering operations in [one set of typed handlers](https://github.com/Ganii1729/twiggy-genie/blob/main/src/tools.ts). Genie calls those handlers directly inside the Worker. External clients reach them over Streamable HTTP. Both paths enforce the same cart and order rules.

### How I decide when Genie should ask a question

I use a [language parser](https://github.com/Ganii1729/twiggy-genie/blob/main/src/language.ts) to identify quantities, dish names, budgets, exclusions and delivery times. For vague requests, I compare three-character sequences in the message with those in example phrases for each cuisine. The [planner](https://github.com/Ganii1729/twiggy-genie/blob/main/src/agent.ts) filters out incompatible dishes and ranks the remaining ones by rating, delivery time and price.

If I say “make it two” with one item in my cart, Genie knows which quantity to change. With an empty cart, it asks one question — “Which dish would you like me to change?” If I ask for a specific dish that’s unavailable in my city, Genie leaves the cart alone.

I use these rules and text matching without calling an external language model, so model inference costs **$0**. Genie handles English and common Romanised Hindi phrases such as “Mujhe kuch tikha chahiye ₹300 ke andar”. Complex requests and unfamiliar phrasing can still fail.

### Why I check confirmation on the server

A “yes” only makes sense for the cart I just saw. If I change a quantity, switch dishes or request a new preview, the old approval should no longer work.

1. I use `preview_order` to return the full cart, address, total, ETA and a single-use `confirmation_id`. The ID expires after **180 seconds**.
2. Genie displays that preview and waits for an explicit yes. The chat sends back the ID associated with the displayed cart.
3. In `place_order`, the server checks the user, source, ID, expiry, cart revision and amount. It rejects stale or reused IDs.
4. For totals **above ₹2,000**, the first approval returns `placed: false` and a new ID. A second approval is required. The final database write prevents two simultaneous confirmations from creating duplicate orders.

I tested the extra step with a ₹5,000 budget in Bengaluru and six Mysore Masala Dosas (`D0001`) from `R001`. At ₹343 each, the total came to **₹2,058**. The first confirmation produced a fresh ID. The second placed the order.

An external assistant is responsible for showing the preview and asking the person for each approval. My server enforces the ID checks and the extra step, but it cannot verify what another assistant showed its user.

### How I handle food restrictions and restaurant data

- **Diet and allergens.** I check the saved profile against the catalogue during search, cart edits and checkout. A search can narrow those preferences. Only a profile change can relax them. The dataset lists allergens but cannot establish kitchen cross-contact safety.
- **Budget and availability.** I recalculate the entire cart using catalogue prices. Each cart belongs to one open restaurant. A rejected edit leaves the previous cart intact. Saving a new profile clears the cart and invalidates the preview.
- **Prompt injection.** I found instructions embedded in eight restaurant descriptions. I discard descriptions when loading the catalogue, so that text never reaches the planner, search results or tool responses. I tested menu requests for all eight restaurants.
- **Delivery time.** I add the longest preparation time in the cart to one trip at an assumed 25 km/h, rounding travel minutes up. I use the city centre unless both latitude and longitude are supplied. Address text is a label. Availability follows the dataset’s `is_open` flag.

## How I use the demo

I set the guest profile to vegetarian, with a ₹500 budget in Bengaluru. In **Preferences**, I can change the city, address, coordinates, diet, allergens and budget. Each guest has a separate cart and a one-day session. For a lasting order history, I sign up or log in through the account menu. That’s also where I check the MCP connection. I use sample account and address details in the demo.

| Feature | How I use it |
| --- | --- |
| Genie’s picks | I can switch between suggestions for the time of day, the fastest options and the lowest prices. |
| Explore | I can sort by price, time or rating, filter for 30 minutes or less and use **Fits my cart** to see additions from the same kitchen within my remaining budget. |
| Order preview | I can see each portion, price, delivery address, ETA and time left to approve. When time runs out I can refresh the preview without rebuilding my cart. |
| Follow-up edits | I can say “swap the paneer for something less spicy” or change a quantity without repeating the whole request. |
| Check my limits | When I ask for “a spicy dosa under ₹300 in 30 minutes, no peanuts”, I can see the vegetarian filter, excluded menu tags, deadline and ₹28 left on a ₹272 preview. Explore applies the same limits. |
| New chat | I can discard old choices and pending approvals. If the cart still has food, Genie keeps its restrictions until I empty it, finish checkout or save a new profile. |
| Adjust my pick | On a single-item preview I can ask for a lower price, faster delivery, less spice or a different dish. Genie keeps the quantity, checks the new total and asks me to approve a new preview if it finds a match. |
| Numbered choices | I can ask “Show me three dosa options” and then say “the second one”. Genie uses the displayed dish ID. |
| Order history | When I ask for “my usual”, Genie checks my latest non-cancelled order against my current profile and budget before rebuilding the cart. |
| Voice and suggestions | I can dictate an editable message, listen to replies and browse suggestions based on the time of day. Speech features depend on browser support, permissions and recognition service availability. |
| Group orders | I can share a cart for 15 minutes. Friends can add dishes from the same kitchen that fit both profiles and the remaining budget. As the host, I’m the only one who can place the order. Previewing the order closes the link. |
| Tracking | I stream replies, tool activity and delivery updates into chat using server-sent events. I can cancel until preparation begins. |

I accelerated the delivery simulator so I could test the full sequence in **80 seconds**. It derives the current state from the order timestamp, so closing the browser doesn’t pause delivery.

| Time after checkout | Status | Can I cancel? |
| --- | --- | --- |
| 0–9 seconds | `PLACED` | Yes |
| 10–24 seconds | `ACCEPTED` | Yes |
| 25–49 seconds | `PREPARING` | No |
| 50–79 seconds | `OUT_FOR_DELIVERY` | No |
| 80 seconds onward | `DELIVERED` | No |

### How I match photos to the menu

I gave each of the 230 distinct names in the catalogue its own image, including Regular, Large, Special and Combo versions of the 46 dishes. I use the full name to look up a WebP photo across the menu, chat, cart and dish details. When several restaurants offer the same dish and portion, I group them on one Explore card. Opening the card lets me compare prices and delivery times.

I keep the 230 WebPs in `web/dishes.tar.gz`. My build unpacks them into `dist/web/dishes` and bundles them in the Worker. The browser loads individual images as I scroll. My tests check every image URL, verify that the 230 files are distinct and check that the restaurant selector keeps the right offer for an existing cart.

### What I changed to make the home screen lighter

I used to fetch the full eligible menu on every new visit. I now return a guest session, an empty cart and three short lists of suggestions in one response. I fetch the full list only when I open Explore. On smaller screens I moved the cart to the header so it leaves the dish controls accessible.

I measured both paths using `npm run bench:home` with the same vegetarian Bengaluru profile and ₹500 budget. The guest flow went from **3 API calls to 1**. In my local run the uncompressed JSON went from **106,479 bytes to 3,939 bytes** (96.3% smaller). The selected dishes vary with the time of day. This comparison excludes HTML, JavaScript, styles, fonts, photos and HTTP headers. I measure response size separately from page load time.

## What my tests showed

On 24 December 2026, I ran all 40 supplied cases locally and against the public demo. They contain 13 distinct request texts repeated across different profiles. I created a new account for each case and ran one case at a time locally and five at a time online.

| Metric | [Local run](https://github.com/Ganii1729/twiggy-genie/blob/main/eval-results.json) | [Public demo](https://github.com/Ganii1729/twiggy-genie/blob/main/eval-live.json) |
| --- | ---: | ---: |
| Cases attempted | 40 | 40 |
| Strict task successes | 35/40 (87.5%) | 35/40 (87.5%) |
| Measured constraint violations | 0 | 0 |
| Mean tool calls per case | 3.10 | 3.10 |
| Mean elapsed time | 243.32 ms | 1,631.42 ms |
| 95th percentile elapsed time | 391 ms | 3,969 ms |
| Model inference cost | $0 | $0 |
| Tools tested with the official MCP SDK | 8/8 | 8/8 |
| Independent MCP scenarios | 15/15 | 15/15 |
| City and diet combinations | 24/24 | 24/24 |
| Injected menus checked over MCP | 8/8 | 8/8 |

I measured elapsed time from account creation through chat streaming and independent checks of the cart or order, including a confirmation turn when the case called for one. I counted each tool call when it started, including failed calls. Setup and verification HTTP requests only count toward elapsed time. The public run includes network round trips.

All **34 automated tests** passed locally. My [15 independent MCP checks](scripts/contract.mjs) use the official SDK and fresh bearer accounts. They cover all four diets, allergen aliases, an injected restaurant, filter combinations, closed kitchens, account isolation, stale approvals and the difference between ₹2,000 and ₹2,058. I also checked sign-up, login, logout, the ₹2,058 confirmation challenge, all eight MCP tools and the full delivery stream on the public deployment. These results cover the published cases and my own checks. The judges’ hidden tests are separate.

I added a second [cross-city SDK suite](scripts/matrix.mjs). It starts 24 independent accounts across six cities and four diets and checks search, menu, add and preview against the original JSON. It also reads all eight menus with injected descriptions, checks the preview address and verifies that no order exists before approval. I report this coverage separately from the sample-intent score.

### What I changed after testing

When I tried “make it two” after a ₹272 preview, the server blocked the extra dosa but the old chat message still asked me to confirm. I now mark previous previews as inactive and explain the edit in rupees. In this case the new total would be ₹544, which is ₹244 over the ₹300 limit. My regression test also reuses the old ID to make sure Genie asks for a fresh review and creates no order.

I started with a Bengaluru non-vegetarian profile and a ₹900 budget, then asked for vegetarian food under ₹300 with no peanuts. Explore still offered 241 incompatible items out of 450. I made the menu, search, Explore and checkout use the same temporary restrictions. My repeat check returned 209 eligible items and zero mismatches. The original saved profile stayed intact. Adding a 30-minute deadline in the browser gave me 42 grouped offers. All 42 displayed prices and ETAs met the two limits.

I also tried “no peanuts or sesame”. The catalogue covers peanuts and has no sesame field. Genie had checked only the first exclusion. I changed how it reads lists and added a refusal test for unsupported ingredients in the same sentence.

I tried “make it two, no peanuts” with lemon rice in the cart. Genie used to change the quantity before reading the new exclusion. I moved the restriction check ahead of the edit and added a test that rejects the old approval too. If the original item conflicts, it stays visible for removal and checkout is blocked.

My first independent MCP run passed 14 of 15 checks. A search could return a ₹343 dish for a ₹300 profile when a client supplied a larger price filter. I now apply the lower of the two limits during search and recheck the whole cart during checkout.

I also tried “Less spicy” on a dosa in the browser. The first version swapped it for rasmalai because the dessert had a low spice rating. I now keep a dosa in the dosa family, show the change in spice level and leave the cart untouched if no suitable match exists.

I compare the full preview, stored cart and final order by value. The SDK and REST handlers can list fields in different orders, so comparing raw JSON strings gave false failures.

### A dish matching bug I found

While testing “chicken biryani for two”, I got a chicken roll. The word “Biryani” was in the restaurant’s name, and my general search combined restaurant and dish text.

I separated `dish_name` from the broader `query` search and added a [regression test for Delhi](https://github.com/Ganii1729/twiggy-genie/blob/main/tests/commerce.test.mjs). Genie now reports that the dish is unavailable there. I still count that case as a missed order because I couldn’t supply the requested meal.

### Why five cases remain unfulfilled

| Case IDs | What I found |
| --- | --- |
| 5 | Pune had no open biryani kitchen. Even the cheapest ten paneer biryanis in the catalogue exceeded the ₹400 profile budget. Genie asked about fewer portions. I tested the two-approval flow separately with the ₹2,058 cart. |
| 15 and 29 | Neither Delhi nor Pune had a matching chicken biryani. Genie left both carts empty. |
| 20 and 34 | Mumbai and Hyderabad had no dessert kitchen in the catalogue. I kept the ₹150 limit and tree-nut exclusion in place. |

My [evaluation script](https://github.com/Ganii1729/twiggy-genie/blob/main/scripts/eval.mjs) gives no fulfilment credit for those five cases. A clarifying question or refusal counts as a success when the supplied expectation calls for it.

I also checked a mismatch in case 6. The request names “Spice House 7”, while `R007` is “Dosa Junction 7”. Genie declines the unknown name. I tested `R007` directly as part of the eight injection checks.

## How I run the project locally

I use Node.js 24, npm and the system `tar` command for the photo archive. The local setup needs no external model, API key or paid database.

```bash
git clone https://github.com/Ganii1729/twiggy-genie.git
cd twiggy-genie
npm ci
npm run check
npm run local
```

I open [http://127.0.0.1:8787/](http://127.0.0.1:8787/) once Miniflare starts. Each restart rebuilds the Worker and gives me a fresh D1 database. I use `npm run dev` with Wrangler when I want to keep local data between runs.

I keep optional settings in [`.env.example`](.env.example). To use a copy in PowerShell I run `Copy-Item .env.example .env` once, edit the copy and run `node --env-file=.env scripts/eval.mjs`. The npm scripts use environment variables from the shell. `BASE_URL` selects the server, `MCP_PATH` selects the SDK endpoint, and `EVAL_CONCURRENCY` and `EVAL_FILE` set the number of concurrent cases and the results file. I keep local overrides out of Git.

With the local server running, I use a second terminal in the repository root for the individual checks.

```bash
npm test
npm run smoke
npm run test:mcp
npm run test:matrix
npm run bench:home
npm run eval
node scripts/lifecycle.mjs
```

- `npm test` runs unit and HTTP integration tests.
- `npm run smoke` connects through the official MCP TypeScript SDK.
- `npm run test:mcp` runs my independent acceptance checks with fresh test accounts.
- `npm run test:matrix` runs 24 city and diet combinations and checks the eight injected menus.
- `npm run bench:home` compares two fresh guest sessions and reports request counts, response sizes and elapsed time.
- `npm run demo:login` creates and verifies a new test login on the selected server.
- `npm run eval` runs the supplied intents and overwrites `eval-results.json` by default.
- `node scripts/lifecycle.mjs` follows the simulated delivery for about 80 seconds.

For a single automated check, I stop the local server so port 8787 is free and run `npm run verify`. It checks types, builds the project, starts a temporary database, runs the test suite, SDK smoke check, both MCP suites and the guest startup comparison, then shuts down.

## How I connect an MCP client

**Public demo base** · `https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie`

I keep `/genie` in the public base URL because the host reserves its root MCP route for sign-in. The standalone Worker serves the same paths at the domain root.

| Connection | Public demo | Local or standalone path |
| --- | --- | --- |
| Fresh test user | `POST /genie/api/eval/token` | `POST /api/eval/token` |
| Streamable HTTP | `/genie/mcp` | `/mcp` |

### Getting a test token

I use this PowerShell example to create an isolated vegetarian account in Bengaluru and list the tools with its bearer token.

```powershell
$base = 'https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie'
$profile = @{
    diet = 'veg'
    allergens = @('peanut')
    city = 'Bengaluru'
    budget = 500
} | ConvertTo-Json

$auth = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile
$headers = @{
    Authorization = "Bearer $($auth.token)"
    Accept = "application/json, text/event-stream"
}
$body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
Invoke-RestMethod -Method Post -Uri "$base/mcp" -ContentType 'application/json' -Headers $headers -Body $body
```

Each token request creates a fresh user and returns `{"token":"…"}`. The supported diets are `veg`, `jain`, `eggetarian` and `nonveg`. I can also supply `address`, `lat` and `lng` for a specific destination. I keep tokens out of the repository.

For MCP Inspector, I select **Streamable HTTP** with the proxy transport, set the endpoint to `https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie/mcp` and send `Authorization: Bearer <token>` on every request. The server rejects foreign browser origins.

### The eight tools I expose

| Tool | Example input | Result |
| --- | --- | --- |
| `search_restaurants` | `{"cuisine":"South Indian","veg":true,"max_price":400,"min_rating":4,"max_eta":45}` | Open kitchens, ETA and up to three matching dishes per kitchen for external clients |
| `get_menu` | `{"restaurant_id":"R001"}` | Compatible dishes, prices, allergens and availability |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` | Updated cart after the server checks every item |
| `view_cart` | `{}` | Items, address, ETA, total, budget and confirmation requirements |
| `preview_order` | `{}` | Full preview, single-use `confirmation_id` and expiry timestamp in milliseconds |
| `place_order` | `{"confirmation_id":"<ID from preview>"}` | A placed order or `placed: false` with a new ID for the second approval |
| `track_order` | `{"order_id":"<ID from checkout>"}` | Current status, order snapshot and cancellation eligibility |
| `cancel_order` | `{"order_id":"<ID from checkout>"}` | `CANCELLED` if preparation hasn’t started |

For cart edits, I use `"mode":"set"` to set an absolute quantity, `"quantity":0` to remove an item, or `replace_dish_id` to swap dishes in one operation.

Additional search filters include `query`, `dish_name`, `restaurant_id`, `diet`, `min_spice`, `max_spice`, `exclude_allergens`, `jain_friendly`, `city`, `max_eta_minutes` and `limit`.

### Repeating my hosted checks

I run the following from the project directory in the same PowerShell session. The scripts create their own users. I save the new results separately so I can compare them with the published run.

```powershell
$env:BASE_URL = $base
npm run smoke
npm run test:mcp
npm run test:matrix
$env:EVAL_CONCURRENCY = '5'
$env:EVAL_FILE = 'eval-live-repeat.json'
npm run eval
Remove-Item Env:BASE_URL, Env:EVAL_CONCURRENCY, Env:EVAL_FILE
```

## Commerce API reference

I use the authenticated session to identify the owner of each cart and order. Sign-up and login accept an email and a password of 10–128 characters. Sign-up also accepts a nested `profile` object.

| Method and path | Purpose |
| --- | --- |
| `POST /api/eval/token` | Create an isolated guest and return a bearer token |
| `POST /api/start`, `GET /api/me?home=1` | Start a guest session or fetch a signed-in session with ranked suggestions |
| `POST /api/chat/new` | Retire pending approval and numbered choices, keeping any existing cart |
| `POST /api/signup`, `POST /api/login`, `POST /api/logout` | Create an account, start a session or revoke it |
| `GET /api/me`, `PUT /api/profile` | Read account state or replace preferences and reset the cart |
| `GET /api/restaurants`, `GET /api/restaurants/R001/menu` | Search restaurants or read a specific menu |
| `GET /api/explore` | Browse eligible dishes within the saved budget |
| `GET /api/cart`, `POST /api/cart` | Inspect or change the cart |
| `POST /api/orders/preview`, `POST /api/orders` | Create a preview or submit a confirmation ID |
| `GET /api/orders`, `GET /api/orders/{id}` | Read order history or track one order |
| `POST /api/orders/{id}/cancel` | Cancel before preparation begins |
| `POST /api/chat`, `GET /api/orders/{id}/events` | Stream replies, tool activity and order updates |
| `POST /api/share`, `POST /api/share/end`, `POST /api/group` | Create a group link, revoke it or contribute to a shared cart |

## How I deploy a standalone copy

I configured the project to run on Cloudflare Workers Free with D1. The delivery simulator derives status from timestamps, so it needs no scheduled job or keep-awake traffic.

```bash
npx wrangler login
npx wrangler d1 create twiggy-genie
```

I replace the `database_id` placeholder in `wrangler.jsonc` with the ID Wrangler returns and keep a single `DB` binding. Then I run `npm run deploy` to build the app, apply migrations and publish the Worker. I set `BASE_URL` to the new `workers.dev` origin and run `npm run smoke` against its `/mcp` endpoint.

My hosting target is **31 January 2027**. Availability depends on the host and free-tier quotas. I use the [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) pages to check those limits.

## AI usage log

| Date (IST) | Tools I used | Work and verification |
| --- | --- | --- |
| 22 Dec 2026 | ChatGPT and Codex | I used AI assistance to plan and implement the Worker, database, MCP handlers, web UI and tests. The verification scripts exercise both HTTP and the shared ordering logic. |
| 22 Dec 2026 | Image generation and Codex | I used generated meal illustrations for the 230 full dish names. The automated checks verify distinct files and working URLs. The pictures illustrate the dishes and portions. |
| 22 Dec 2026 | ChatGPT and Codex | I used AI assistance for the documentation, live testing, review of failed cases and follow-up fixes. I kept the five unfulfilled sample requests in the published results. |
| 23 Dec 2026 | ChatGPT and Codex | I used AI assistance to compare Explore with checkout, fix mixed exclusion lists and spoken amounts, show active limits in previews and test the public MCP server across all cities and diets. |
| 24 Dec 2026 | ChatGPT and Codex | I used AI assistance to reduce startup requests, add ranked picks and filters, redesign the cart preview and test the new guest flow against the existing menu. |

Genie itself uses local code for parsing and ranking. The chat sends no requests to a hosted language model.

## Data and credits

I used the Twiggy Genie v1 catalogue and 40 sample intents supplied for India AI Open Round 2. I kept the original restaurant and dish IDs so each result can be traced back to the dataset.

I built the interface with React, Lucide icons and DM Sans. I used AI tools to help with implementation, testing and the food images. The images illustrate each dish and portion type. Actual plating, sides and ingredients can vary by kitchen. [Dependency notices](https://github.com/Ganii1729/twiggy-genie/tree/main/notices) are included in the repository.
