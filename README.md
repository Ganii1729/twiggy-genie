# Twiggy Genie

[Open the food assistant](https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie) · [Architecture](ARCHITECTURE.md) · [Evaluation records](eval-results.json)

Twiggy Genie turns a food request into a safe, reviewable cart. The React app and external MCP clients use the same TypeScript commerce operations. Indian rupees, simulated payments and an accelerated delivery clock keep every demonstration reproducible.

**Demo base URL** `https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie`

Use the complete base, including `/genie`. This host reserves the domain's top-level MCP route for its native sign-in. A standalone Cloudflare deployment serves the required routes at the domain root. The web page, commerce API and MCP server ship together.

## Try it in under a minute

1. Open the demo. Guest mode starts in Bengaluru with a vegetarian profile and ₹500 budget. Edit Preferences to choose a city, coordinates, budget, diet and allergens. Use sample data.
2. Type “Something spicy under ₹300 in 30 minutes, no peanuts”. Expand the tool trace to see the calls. Inspect the cart and the delivery estimate.
3. Say “yes” only when the preview matches. Watch the order status in the chat. Cancel within the first 25 seconds or wait 80 seconds for delivery.
4. Use the account icon for sign-up, sign-in and the MCP connection check. Sign up before building a persistent history. Guest sessions expire in a day and use separate carts.
5. For the high-value flow, set the budget to ₹5,000. Start a new cart, order six Mysore Masala Dosas and, if the total is above ₹2,000, confirm twice. For a deterministic high-value case use six of D0001.

## Run locally

Use Node.js 24 and npm. No third-party API keys, paid database or external model are required.

```sh
npm ci
npm run check
npm run local
```

For one automatic test run from a stopped server, use `npm run verify`. It builds the project, starts a temporary database, runs the tests and MCP client, and shuts down.

Open [localhost:8787](http://127.0.0.1:8787). This starts the bundled Worker with a fresh Miniflare D1 database. Rebuild by restarting the command after edits. Use `npm run dev` for Wrangler's persistent local D1 instead.

In another terminal, run the following from the repository root.

```sh
npm test
npm run smoke
npm run eval
node scripts/lifecycle.mjs
```

The integration suite exercises actual HTTP calls and some focused unit checks. The smoke test is a real MCP SDK client. The lifecycle check takes about 80 seconds. The eval script replaces `eval-results.json` with the latest run by default. To repeat the hosted benchmark, set BASE_URL to the full public base, EVAL_CONCURRENCY to 5 and EVAL_FILE to eval-live.json. Each test uses isolated, newly created demo users.

## Connect over MCP

Obtain a fresh test token using this PowerShell example. Change the base to your own origin when running the standalone Worker.

```powershell
$base = 'https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie'
$profile = @{ diet = 'veg'; allergens = @('peanut'); city = 'Bengaluru'; budget = 500 } | ConvertTo-Json
$auth = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile
$headers = @{ Authorization = "Bearer $($auth.token)"; Accept = "application/json, text/event-stream" }
$body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
Invoke-RestMethod -Method Post -Uri "$base/mcp" -ContentType 'application/json' -Headers $headers -Body $body
```

Each POST returns `{"token":"…"}` for a new user. Supported diets are `veg`, `nonveg`, `eggetarian` and `jain`. Add optional `address`, `lat` and `lng` for a specific destination. Never commit a bearer token.

For MCP Inspector use Streamable HTTP at `https://twiggy-genie-tiffin.hihellohi6691.chatgpt.site/genie/mcp`. Use its proxy transport and send `Authorization: Bearer <token>` on every request. The endpoint rejects foreign browser origins. For the repeatable SDK test use the following commands.

```powershell
$env:BASE_URL = $base
npm run smoke
Remove-Item Env:BASE_URL
```

| Tool | Input example | Result |
| --- | --- | --- |
| search_restaurants | `{"cuisine":"South Indian","veg":true,"max_price":400,"min_rating":4,"max_eta":45}` | Open, compatible kitchens, ETA and up to three matching dishes per kitchen for external clients |
| get_menu | `{"restaurant_id":"R001"}` | Profile-compatible menu with price, allergens and availability |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Updated basket. Use `mode:"set"` for absolute quantity, zero to remove or `replace_dish_id` for an atomic swap |
| view_cart | `{}` | Items, total, address, budget, ETA and approval policy |
| preview_order | `{}` | A new single-use confirmation_id and expiry timestamp in milliseconds |
| place_order | `{"confirmation_id":"from preview"}` | Placed order or a second challenge with `placed:false` and a new ID |
| track_order | `{"order_id":"from checkout"}` | Status, snapshot and cancellation eligibility |
| cancel_order | `{"order_id":"from checkout"}` | CANCELLED before preparation begins |

Show the entire preview to the human. Obtain an explicit yes for each approval. A stale ID is rejected. An assistant outside Twiggy must implement the human prompt. Server code enforces the token, quote, expiry, version, amount and second step.

## Commerce API

All account, cart and order reads require the matching bearer. Sign-up and login accept an email and a password of 10–128 characters. Sign-up also accepts a nested profile.

| Method and path | Purpose |
| --- | --- |
| POST /api/signup, /api/login, /api/logout | Issue or revoke a session |
| GET /api/me, PUT /api/profile | Read account state or replace preferences and reset cart |
| GET /api/restaurants, /api/restaurants/R001/menu | Query kitchens or a specific menu |
| GET /api/explore | Browse eligible options under the saved budget |
| GET or POST /api/cart | Inspect or edit a basket |
| POST /api/orders/preview, POST /api/orders | Obtain a preview, then submit a confirmation ID |
| GET /api/orders, GET /api/orders/{id} | History and tracking |
| POST /api/orders/{id}/cancel | Cancel before preparation |
| POST /api/chat, GET /api/orders/{id}/events | Server-sent events for replies, tool activity and delivery |
| POST /api/share, /api/share/end, /api/group | Open, revoke or contribute to a group cart |

Search also accepts `query`, `dish_name`, `restaurant_id`, `diet`, `min_spice`, `max_spice`, `exclude_allergens`, `jain_friendly`, `city`, `max_eta_minutes` and `limit`. A saved budget is a hard cart limit. Raising it requires an explicit profile change.

## Evaluation results

The [live run](eval-live.json) used five concurrent independent users. The [local run](eval-results.json) used a single user at a time. Wall time includes token creation, chat streaming, state verification and a yes turn for a feasible checkout. Calls count traced tool starts, including failed calls. HTTP setup and independent verification requests do not count as tools.

| Metric | Local | Public demo |
| --- | ---: | ---: |
| Supplied intents attempted | 40 | 40 |
| Strict task successes | 35 / 40 (87.5%) | 35 / 40 (87.5%) |
| Measured constraint violations | 0 | 0 |
| Mean tool calls per intent | 3.10 | 3.10 |
| Mean elapsed time | 255.5 ms | 3,479.38 ms |
| p95 elapsed time | 477 ms | 7,965 ms |
| Model inference spend | $0 | $0 |
| Official SDK tool coverage | 8 / 8 | 8 / 8 |

All 13 automated tests passed locally. On the public deployment, separate requests verified sign-up, login, logout, a second approval challenge on ₹2,058, all eight MCP operations and the full five-state delivery stream through 80 seconds. The hosted numbers include multiple round trips over the test network.

The planner combines character-trigram retrieval with explicit language rules. It makes no remote model calls. A local measurement does not predict internet latency or free-tier availability. The 40 supplied cases contain 13 unique request texts across different profiles. This evaluation is separate from the judges’ hidden tests and scoring.

| Missed cases | Observed constraint |
| --- | --- |
| 5 | Pune has no open biryani kitchen. The cheapest ten paneer biryanis anywhere also exceed the ₹400 profile budget. The agent asks about fewer portions and never creates a fictitious large cart. |
| 15, 29 | No local chicken biryani in Delhi or Pune. Restaurant names containing “Biryani” cannot satisfy a dish request. |
| 20, 34 | No dessert kitchen in Mumbai or Hyderabad. The corresponding tree-nut exclusions and ₹150 limit stay in force. |

The evaluator gives no fulfilment credit for these five cases. It separately counts expected questions and explicit refusals as successful outcomes when the supplied expectations call for them. The high-value regression creates a valid ₹2,058 basket in Bengaluru and checks both confirmation IDs. The injection test sends real menu requests for all eight affected restaurants, including R007. Intent 6 names “Spice House 7”, whereas R007 is Dosa Junction 7. Genie refuses the unknown name.

## Features and limitations

- English and common Romanised Hindi requests, quantity changes, swaps, reordering and time-of-day suggestions. Try “Mujhe kuch tikha chahiye ₹300 ke andar”.
- Microphone input fills an editable draft. The speaker control reads replies. Browser support, microphone permission and recognition service availability vary.
- Group links allow compatible additions to one kitchen. The host alone confirms. A preview closes sharing.
- The six cities use bundled centre coordinates unless both coordinates are supplied. Address text is a label. Restaurant availability follows the supplied flag. Food photography illustrates cuisines and can differ from the exact dish.
- The parser has bounded vocabulary. It does not guarantee arbitrary free-form language understanding. The data cannot establish cross-contact safety. Use synthetic addresses and account details.
- See [ARCHITECTURE.md](ARCHITECTURE.md) for state transitions, data ownership, ETA assumptions and deployment boundaries.

## Free standalone deployment

Use a Cloudflare Workers Free account with D1. Keep the account on the free plan. No model billing, card-based inference service, scheduler or keep-awake traffic is required. Free accounts have usage limits. Check [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) before submission.

```sh
npx wrangler login
npx wrangler d1 create twiggy-genie
```

Replace the placeholder database_id in wrangler.jsonc with the returned ID, keeping a single DB binding. Run `npm run deploy` to build, apply migrations and publish the Worker. Set BASE_URL to the resulting workers.dev origin and rerun the smoke test. The standalone Worker exposes `/mcp` directly. Keep the deployment and D1 database active through 31 January 2027.

## Credits

The catalogue and 40 evaluation prompts are the supplied India AI Open Round 2 Twiggy Genie v1 data. Original IDs are preserved. The brief and dataset are independent of the implementation. The UI uses React, Lucide icons, DM Sans and an AI-generated food photo grid. Dependency notices are in [notices](notices). Development used AI assistance for implementation, visuals and testing. No production delivery or payment service is connected.

