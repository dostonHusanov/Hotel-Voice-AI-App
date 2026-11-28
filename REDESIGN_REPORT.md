# HotelVoice AI — redesign and problem review

The existing Next.js, Supabase and ElevenLabs implementation has been improved in place. No database tables or environment-variable names were replaced. The configured agent ID is unchanged.

## A. UI improvements

- **Guest dining:** off-white surfaces, navy text and restrained warm-gold accents; a clear room-service heading and primary action; the official voice widget embedded in a dedicated card; concise microphone guidance and genuine embed loading/error states. Call connection/disconnection and conversation errors remain in the real widget.
- **Live menu:** categories, database prices, availability, descriptions, loading states, empty states and retry. No invented menu entries, stock levels or prices.
- **Kitchen:** a light operational workspace with prominent room numbers, order IDs, Singapore receipt timestamps, quantities, line totals, notes, totals and semantic status labels. Each ticket offers only its next valid action.
- **Controls:** room/order-ID/dish search, status filtering, oldest/newest ordering, active-order and delivered-history views, five summary counts, manual refresh and automatic polling, optional sound alerts and visible success confirmations.
- **Accessibility:** labelled controls, keyboard focus styles, skip navigation, meaningful headings, text alongside status colours, live feedback, reduced-motion support, larger operational text and measured contrast corrections. Desktop, tablet and mobile layouts were inspected. Automated checks are a useful baseline, not a substitute for assistive-technology user testing.
- Removed unsubstantiated delivery estimates, fixed “online” claims and hardcoded sample totals. Light mode is the finished operational design; a dark-mode toggle was deferred.

## B. Verified problems and fixes

| Finding in the previous implementation                                                                                                       | Fix                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `verifyWebhookSecret` always returned authorized.                                                                                            | Validate the server-side shared secret; missing configuration fails closed.                                                                                                          |
| GET requests containing order fields bypassed kitchen auth and created orders; the calculation endpoint could also submit them.              | GET only lists authorized kitchen orders; calculation is POST-only and has no persistence side effects.                                                                              |
| Missing confirmation was accepted, and missing room defaulted to 101.                                                                        | Require explicit `confirmed: true` and a real room number. Align the room-length limit with SQL (16 characters).                                                                     |
| A process-global cache let a submission borrow a different caller’s items. Deep scanning could mistake text in notes for items.              | Remove the cache and deep-scan fallback; validate explicit items for each submission.                                                                                                |
| Generated idempotency keys changed every 15 seconds, allowing retries to become new orders.                                                  | Require a stable key; retry the saved order and reject reuse with different content.                                                                                                 |
| RPC errors fell back to separate order/item inserts, risking partial writes. Returned item prices could differ from the committed RPC total. | Require the atomic function; return its committed order/item snapshot. Lock menu rows while the function computes and persists prices.                                               |
| The checked-in SECURITY DEFINER function relied on PostgreSQL's default public execution grant.                                              | Set a fixed search path and revoke public/anon/authenticated execution; grant only service_role. Verify grants in isolated PostgreSQL. Hosted grants were not inspected or modified. |
| A default staff password appeared in browser code; raw passwords were stored in sessionStorage and cookies. Logout left the cookie behind.   | Remove default credentials and stored passwords; use signed, expiring HttpOnly sessions, production Secure cookies, same-origin mutation checks and cookie-clearing logout.          |
| Background refresh errors were hidden, overlapping reads could overwrite newer changes, and action errors could disappear during refresh.    | Serialize polling, invalidate outdated reads, enforce request timeouts, retain the last snapshot with a visible error, and keep action failures separate.                            |
| A latest-200 query could omit older active tickets once newer delivered orders filled the result.                                            | Fetch all active tickets in batches and the latest 200 delivered orders; label the delivered-history limit.                                                                          |
| Concurrent status writes had no compare-and-update condition.                                                                                | Update only the status version read; return a conflict if it changed. Keep the database transition trigger.                                                                          |
| Dependency audit identified vulnerable nested PostCSS.                                                                                       | Resolve Next.js's PostCSS through the compatible patched version; no Next.js major upgrade.                                                                                          |

Service-role and webhook credentials remain server-side. The browser imports only public types/formatters. The new guest page does not fetch private orders. No existing production data was modified.

## C. Testing

- TypeScript: `npm run typecheck` — passed.
- Production build: `npm run build` — passed.
- Backend: `npm test` — **17 tests passed**. Tests execute actual route and library code through the actual Supabase client, using an isolated PostgREST-compatible test adapter backed by PostgreSQL/PGlite. Covers auth, signed cookies, expiry, logout, cross-origin requests, guest privacy, menu availability, integer pricing, quantity limits, explicit confirmation/room/items/key, concurrent retries, stored-price replay, missing-RPC failures, status progression/conflicts, active-order visibility, transaction rollback and restricted RPC access. The upgrade migration is also rerun to verify that it preserves menu customizations and orders.
- Browser: `npm run test:ui` — **7 tests passed**, including zero automated WCAG violations in the tested first-party guest and kitchen states. Covers fixture-based guest/kitchen flows at desktop, tablet and mobile sizes; login/logout; search/sort/filter; status progression and confirmation; background failures and retry; skeleton/empty states; automated WCAG 2 A/AA and WCAG 2.1 AA checks.
- Real integration smoke check: the existing menu returned eight items and the actual ElevenLabs embed registered and rendered its native call controls. No microphone conversation was started.
- Browser bundle scan: no configured service-role key, webhook secret or staff password found in emitted static assets.
- Dependency audit: `npm audit` reports zero known vulnerabilities at verification time.

**Limits:** hosted Supabase writes, production cookie behavior over HTTPS, physical microphone permissions/audio quality, deployed ElevenLabs tool headers, voice-to-order completion and hosted database permissions require a supervised deployment check. UI lifecycle tests use fixtures; backend transaction tests run locally, not against the hotel’s live database. Browser automation used isolated Chrome because the in-app browser control tool was unavailable.

## D. Deployment actions and future work

1. **Apply the upgrade migration** `supabase/migrations/20261111_harden_order_rpc.sql` before deploying. It changes the privileged function and grants without touching menu data. Do not rerun the full seed schema on an existing customized menu.
2. **Verify ElevenLabs server tools:** POST calculation/submission URLs, a matching `x-elevenlabs-secret` header, explicit complete order payloads and stable per-order retry keys. Browser client-tool shortcuts and unauthenticated GET compatibility are deliberately removed because they bypassed security.
3. **Rotate any credentials copied from older committed examples.** `.env.example` now contains placeholders. Existing local/deployed secrets were not changed.
4. Complete a supervised voice order through confirmation, kitchen preparation, ready and delivery after deploying the schema and app together.
5. Before wider staff rollout, add individual staff identities/roles and centralized sign-in rate limiting. The current shared-password model is retained, with safer sessions; it is not a multi-user identity system.
6. Add paginated historical reporting if more than 200 completed orders need review. Consider Supabase realtime subscriptions only if polling volume warrants them. Add dark mode after the core light workflow is validated by kitchen staff.

Widget behavior was checked against the [official ElevenLabs widget documentation](https://elevenlabs.io/docs/eleven-agents/customization/widget) and the [official widget implementation](https://github.com/elevenlabs/packages/tree/main/packages/convai-widget-core/src).
