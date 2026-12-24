# How Twiggy Genie works

A delivery order starts with a user, a catalogue match and a cart. A chat message can propose a dish, but it cannot authorise a purchase on its own.

## Request paths

```mermaid
flowchart TD
  Browser["React chat"] --> Chat["POST /api/chat"]
  Browser --> HTTP["Commerce REST routes"]
  Client["MCP client"] --> RPC["POST /mcp"]
  Chat --> Agent["Intent parser and planner"]
  Agent --> Tools["Authenticated toolbox"]
  RPC --> Tools
  HTTP --> Tools
  Tools --> Guard["Catalogue, diet and cart checks"]
  Guard --> Data["Bundled JSON indexes"]
  Tools --> DB["D1 users, sessions and orders"]
  DB --> SSE["Status event stream"]
  SSE --> Browser
```

The Worker serves the UI and the APIs at one origin. Each request authenticates before constructing a per-request `Toolbox`. The MCP endpoint and Genie execute the same eight typed handlers in-process. A loopback HTTP call would add latency and repeat authentication. The SDK client test uses the actual HTTP endpoint. REST routes also cover account management, browsing, streaming and short-lived invitations.

## Code map

| Module | Responsibility |
| --- | --- |
| src/catalog.ts | Normalise profiles, index by ID, filter, calculate ETA and price an entire cart |
| src/recommendations.ts | Rank eligible offers by time of day, price or ETA and remove repeated portion variants |
| src/store.ts | Authenticate, check revisions, persist previews, commit orders and derive status |
| src/tools.ts | Define Zod schemas, reject extra inputs, dispatch operations and validate results |
| src/mcp.ts | Stateless Streamable HTTP, JSON-RPC negotiation and structured tool results |
| src/language.ts | Identify quantities, constraints, dishes and approximate cuisine matches |
| src/agent.ts | Clarification, edits, reorders, previews and approval state |
| src/groups.ts | Give friends restricted, expiring permission to add a dish |
| src/server.ts | HTTP routing, access checks, SSE events and error mapping |
| web/api.ts, web/main.tsx, web/art.tsx | Session transport, screens, cart, voice and illustrations |
| web/checkout.tsx | Show the current preview, approval step and expiry countdown |
| db/schema.ts, drizzle/ | Schema and versioned SQLite migrations |

## Home and menu loading

I use `POST /api/start` for a fresh browser guest. The server creates the same kind of isolated session as `POST /api/eval/token` and adds an empty basket, active limits and at most four suggestions for each of three rankings. Existing sessions use `GET /api/me?home=1`. The evaluation endpoint still returns only a token.

I rank only eligible open offers. For the personalised row I consider the hour in India, rating, price and ETA, then favour different cuisines and skip repeated portion variants. The other rows put the shortest ETA or the lowest price first. A change of tab on the home page needs no network request.

The first visit to Explore costs an extra request. I keep its results in memory for the current city, coordinates and active limits, abort abandoned requests and reset the menu on account changes. I group the offers by full dish name and restaurant and render them in batches of 12. The optional cart filter checks the current kitchen and remaining budget. The server still validates each edit. The chat stream returns the updated cart, so routine replies need no follow-up account request.

## Safety boundaries

- The profile saved on the server controls diet, allergies and budget. A tool cannot supply an owner ID. Search can narrow a profile. It cannot relax it. A vegetarian gets veg dishes, a Jain user also requires the Jain flag, an eggetarian gets veg or egg, and a non-vegetarian can select any category. Unknown profile allergens stop profile creation. Only catalogue metadata is available for ingredient checks.
- A dish ID resolves to a single price and restaurant. The browser cannot set unit price, line subtotal, ETA, status or rating. Every add or swap reprices the proposed cart, including its other lines. A rejected edit leaves the original cart intact. A saved profile edit empties the cart and invalidates the preview.
- Restaurant descriptions are removed at ingestion. The search index, tool outputs and language parser never receive them. The test suite examines all eight injected rows. React renders names as text.
- Tokens have two random UUIDs and a server expiry. D1 stores a SHA-256 digest of each bearer token. Password verifiers use Web Crypto PBKDF2-SHA-256, 100,000 iterations and a separate random salt per account. The demo applies issuance and login throttles. Browser tokens live in session storage. No tokens go in the source or tool traces.
- The MCP transport rejects foreign browser origins. Non-browser clients can omit Origin. GET returns 405 because this server sends single JSON replies. Tool failures use `isError`. Only Genie and the status route need long-lived event streams.

## Confirmation and concurrent requests

```mermaid
flowchart TD
  Edit["Cart edit"] --> Preview["Preview, 180 s"]
  Preview --> Check{"ID, owner, source, time and revision valid?"}
  Check -->|No| Reject["Reject, request new preview"]
  Check -->|Yes| Large{"Above ₹2,000 and first approval?"}
  Large -->|Yes| Again["Replace ID, ask again"]
  Again --> Check
  Large -->|No| Commit["Conditional insert and consume quote"]
  Commit --> Order["One immutable order snapshot"]
```

A user row holds at most one quote. Revision changes make stale writers fail. A second preview supersedes the first one. Cart edits invalidate the ID. The final D1 batch inserts only if the user, revision, ID and database-clock expiry match. It consumes the cart only if the new order exists. The loser of a simultaneous checkout cannot insert another order.

The countdown uses the server's expiry timestamp. Refreshing an expired preview asks the server for a new ID and still requires approval. The chat UI echoes the ID it actually displayed with the next explicit approval. It will redisplay a preview if the ID is missing. A chat quote cannot be redeemed by an unrelated MCP session flow. An external assistant must collect human consent before calling `place_order`. The server can verify possession of a fresh ID and enforce the extra step. It cannot tell whether an independent client actually asked its human.

## Data model and timing

| Table | Key | Stored fields and invariants |
| --- | --- | --- |
| users | id | Unique optional email, verifier, profile, small cart of ID/quantity pairs, chat constraints, quote, revision and optional hashed invitation |
| sessions | token digest | Owner foreign key and expiry, revoked on sign-out |
| orders | random order ID | Owner, checkout snapshot, creation time and optional cancellation time. History index covers owner and creation time |
| limits | hashed key | Window expiry and attempt count |

Catalogue rows are immutable per build. The Worker loads 120 restaurants, 3,000 dishes and 120 menu lists once per isolate. A city search visits 20 restaurants and up to 500 dishes. A menu has 25 raw dishes. D1 handles mutable state. A single cart belongs to one kitchen, which keeps the ETA and delivery address unambiguous.

Distance uses the Haversine formula with Earth radius 6,371 km. Optional coordinates override the city centre. An address label by itself does not geocode. Travel minutes are rounded up at an assumed 25 km/h. One dish uses prep plus travel. A single-kitchen cart uses the slowest prep plus one trip, assuming parallel preparation. Prices are integer rupees with no invented fees. The dataset's `is_open` flag controls availability at all hours so judges can exercise it overnight.

| Elapsed time | Status | Cancellation |
| --- | --- | --- |
| 0–9 s | PLACED | Yes |
| 10–24 s | ACCEPTED | Yes |
| 25–49 s | PREPARING | No |
| 50–79 s | OUT_FOR_DELIVERY | No |
| 80 s onward | DELIVERED | No |

The simulator reconstructs state from creation and cancellation times on every read. Closing a browser or restarting an isolate does not pause it. SSE reads the latest row at most every four seconds and emits changes. Cancellation uses a conditional update. Its terminal state overrides the timeline.

## Language decisions and trade-offs

The planner first recognises approvals and explicit actions. For a food request it extracts slots and finds the longest matching dish name. For vague cuisine phrases it compares character trigrams with hand-written phrase examples using cosine similarity. It requires a score above 0.46 for that fallback. Candidate ranking favours higher rating, lower ETA and lower price. Light meals get an additional preference for dishes such as salads and idli. Exact diet, exclusions, deadline and spend checks run before ranking.

A vague request or a quantity without a target gets one question. A specific unavailable request stays unfilled. Edits reuse cart lines, and the usual meal comes from the newest non-cancelled order after fresh checks. This design supports English and common Romanised Hindi phrases. Complex instructions, arbitrary multilingual speech, unknown ingredients and nutritional claims remain outside reliable coverage. There is no external LLM or per-token charge.

### Context and feedback

I store temporary restrictions and the IDs of the last numbered choices in the user row’s `context` JSON. A preference such as “no peanuts” can narrow the next search without adding food. The next selection uses the ID that was shown. Once the suggestions are consumed or another ordinary search replaces them, an ordinal cannot replay that selection.

I compute the active diet, excluded allergens, budget and deadline in `activeLimits`. The stricter diet wins, the exclusion set is the union, and the lower spending cap wins. Search, menu, Explore and validation read this same combination. A menu price is for one portion. Checkout validates the total for all lines. The chat preview shows the remaining amount after subtracting the full basket.

`GET /api/me` and the final chat event return the active limits separately from the saved profile. Changing the city, coordinates or limits invalidates the current menu. A new chat clears pending approval and the list of options on the server. If the cart is empty it also drops temporary restrictions.

I parse constraints before applying quantity edits and swaps. Each add, preview and checkout validates the proposed basket against the saved profile and active cart limits. I allow removals so a person can resolve an existing conflict. Emptying the cart, saving a profile or completing checkout clears the temporary restrictions. Profile restrictions remain in force until the user changes the profile.

The feedback controls send the same messages as typed chat. Lower price and faster delivery look for a strictly better offer on the same base dish. Less spicy looks for a lower spice level within the dish family unless I name a replacement. A savoury dish stays savoury when I use the adjustment buttons. Different dish excludes all portions of the original dish. A failed search leaves the cart intact. Any new chat turn other than approval closes the old approval window.

### Verification boundaries

I use three separate checks. The commerce suite tests catalogue rules and state transitions. The SDK suite exercises public authentication, validation and order operations through HTTP. The cross-city SDK suite uses the original catalogue as its comparison source for all 24 city and diet combinations. It inspects eight injected menus and stops at preview. The sample evaluator creates fresh profiles, streams chat, reads the saved cart independently and checks it against the catalogue. Where an order is expected and feasible it confirms the preview and compares the persisted snapshot. Object keys can arrive in different orders, so the comparison checks values recursively.

## Group ordering

Starting a group requires an existing cart. The host shares a 15-minute secret in the link fragment. The guest sends it in an authenticated POST body. The fragment is absent from HTTP request URLs. The server looks up a digest, intersects both profiles, restricts additions to the host's kitchen and checks the remaining budget. Guests receive menu choices and a success message. No guest receives the host address, order ID, checkout ID or session. The host can revoke access, and preview or emptying the cart closes the invitation.

## Production boundaries

This is a contest simulation. For real orders, add verified identity, stronger managed password storage, robust account recovery, abuse controls, data retention and deletion jobs, audit logs, verified ingredient data and an explicit payment authorisation service. Browser speech input can use the browser vendor's recognition service, so use sample requests only.

