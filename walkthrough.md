# Security Summary

**Reviewed Files**: 9 (`server.ts`, `server/store.ts`, `server/ws.ts`, `supabase/schema.sql`, `src/App.tsx`, `src/components/AdminDashboard.tsx`, `src/components/SocialAndTournaments.tsx`, `src/components/games/ExternalGameFrame.tsx`, `package.json`)
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Admin Status Enforcement | `server.ts` | 145 | `requireAdmin` verified `role === 'admin'` without checking whether the account's `status` was still `active`. | Medium | Fixed | Added `user.status !== 'active'` check returning `403` inside `requireAdmin`, matching `requireAuth`. |
| Timing-Safe Webhook Verification | `server.ts` | 1244 | External game webhook secret comparison used standard string equality (`!==`). | Medium | Fixed | Added `constantTimeCompare` using `crypto.timingSafeEqual` for `/api/connector/score`. |
| OAuth Popup Origin Handling | `server.ts` | 674 | Google OAuth callback HTML fell back to `window.opener.postMessage(payload, '*')` if targeted `postMessage` threw. | Medium | Fixed | Removed wildcard `'*'` fallback for payloads containing `exchangeCode`; only posts successful payloads to the validated `origin`. |
| URL Scheme & Rate Limiting | `server.ts` | 70, 2056 | Auth/reset/payment endpoints lacked per-IP rate limits, and external game `launchUrl` updates lacked strict URL validation. | Medium | Fixed | Added sliding-window `createRateLimiter` middleware on auth, reset, claim, and payment routes, baseline HTTP security headers, and `isSafeHttpUrl` validation on external game creation/updates. |
| Supabase Profile & Secret Isolation | `supabase/schema.sql` | 350, 444 | `profiles` allowed public `SELECT` (including `email`), lacked a trigger guarding `coins`/`xp`/`subscription`/`role` on direct updates, and lacked isolated tables for credentials/secrets. | High | Fixed | Scoped `profiles` reads to owner/friends/admin, added `public_profiles` and `public_games` safe views, added `protect_profile_authoritative_fields()` trigger, and locked `user_credentials`, `password_reset_tokens`, and `admin_secrets` behind RLS (`service_role` only). |
| Payment Integrity & Replay Guard | `server.ts` | 1094 | Standard upgrades did not check admin payment visibility toggles, and crypto submissions needed server-side plan pricing and replay protection. | High | Fixed | Added server-authoritative `PAYMENT_PLANS` pricing, `showPaymentMethods`/`cryptoEnabled` enforcement, `txHash` uniqueness checks, and admin approval/rejection flows. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Session & Token Handling | `src/App.tsx`, `server/store.ts` | Auth bearer tokens are generated with `crypto.randomBytes(32)` and held strictly in React state memory (never stored in `localStorage` or `sessionStorage`). |
| Password & Reset Storage | `server/store.ts`, `server.ts` | Passwords use `scrypt` with per-user 16-byte random salts and `timingSafeEqual`; password reset codes are SHA-256 hashed with 5-attempt lockout and 15-minute expiry. |
| Role & Notification Isolation | `server.ts`, `supabase/schema.sql` | Admin endpoints enforce `requireAdmin`, and user/admin notifications enforce strict audience and `recipientUserId` ownership checks. |
| Dependency Audit | `package.json`, `bun.lock` | Checked with `bun audit`; zero high or critical vulnerabilities reported (two moderate build-time dev-dependency advisories inside `vite-plugin-pwa > workbox-build > glob`). |

## PoC Verification

### 1. Supabase Authoritative Profile Field & Secret Protection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege / Economy Tampering & PII Exposure |
| Impact | High |
| Affected File | `supabase/schema.sql:444` |
| Test Scenario | Authenticated player attempts `UPDATE public.profiles SET coins = 999999, subscription = 'premium', role = 'admin'` or queries `public.profiles` / `public.admin_secrets` as `anon`. |

#### How It Was Fixed
Added `protect_profile_authoritative_fields()` `BEFORE UPDATE` trigger, scoped `profiles_select_scoped` RLS policy, exposed non-PII discovery via `public_profiles` view, and enabled RLS with no public policies on `user_credentials`, `password_reset_tokens`, and `admin_secrets`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Direct PostgREST `UPDATE` arrives on `public.profiles` from an `authenticated` user | Enters `trg_protect_profile_fields` |
| 2 | `protect_profile_authoritative_fields()` checks `auth.role() = 'service_role' or public.is_admin()` (`supabase/schema.sql:451`) | Fails for non-admin browser users |
| 3 | Checks `new.coins is distinct from old.coins` / `subscription` / `role` | Raises exception and **aborts mutation** |

#### Conclusion
**Fix Verified** - Browser clients cannot self-grant coins, XP, Hive Pro status, or admin privileges, and cannot read private credentials or other players' email addresses.

### 2. Crypto Payment Toggle, Replay & Admin Approval Enforcement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Payment Bypass & Transaction Hash Replay |
| Impact | High |
| Affected File | `server.ts:1094` |
| Test Scenario | Player submits a crypto payment when payments are hidden (`showPaymentMethods: false`), replays an existing `txHash`, or attempts to call `/api/admin/transactions/:id/approve`. |

#### How It Was Fixed
Enforced server-side visibility checks (`showPaymentMethods` & `cryptoEnabled`), server-authoritative plan pricing (`PAYMENT_PLANS`), `txHash` regex + uniqueness checks, and `requireAdmin` gating on transaction approval/rejection/refund endpoints.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request hits `POST /api/payments/crypto/submit` when `showPaymentMethods` is `false` | Returns `403` immediately |
| 2 | Duplicate `txHash` submitted when payments are enabled | `store.transactions.some(...)` matches and returns `409 Conflict` |
| 3 | Player calls `POST /api/admin/transactions/:id/approve` | `requireAdmin` rejects with `403 Forbidden` |

#### Conclusion
**Fix Verified** - Hidden payment methods cannot be invoked, duplicate transaction hashes cannot be replayed, and only active administrators can approve crypto payments.
