# Supabase schema for CloudCertPrep

This file documents the Postgres schema that CloudCertPrep relies on. The schema lives inside a Supabase project; it is not currently managed by a migrations tool. This README is the source of truth for "what does the database look like" when setting up a fresh Supabase project or when reviewing schema changes.

If you change the schema, **update this file in the same PR**. Otherwise this drifts and becomes worse than no documentation.

---

## Tables

### `exam_attempts`

One row per completed mock exam (only saved when `time_taken_seconds >= 60` to filter out trivial click-throughs).

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` PK | Default `gen_random_uuid()` |
| `user_id` | `uuid` FK | References `auth.users(id)`, cascade on delete |
| `cert_code` | `text` NOT NULL | e.g. `'clf-c02'`, `'saa-c03'` |
| `attempted_at` | `timestamptz` NOT NULL | Default `now()` |
| `score_percent` | `numeric` NOT NULL | 0-100, raw correct/total |
| `scaled_score` | `integer` NOT NULL | 100-1000 (AWS scoring scale) |
| `passed` | `boolean` NOT NULL | `scaled_score >= cert.passingScore` |
| `time_taken_seconds` | `integer` NOT NULL | Total elapsed time |
| `total_questions` | `integer` NOT NULL | Usually 65 |
| `correct_answers` | `integer` NOT NULL | Raw count |
| `domain_scores` | `jsonb` NOT NULL DEFAULT `'{}'` | Per-domain scores keyed by stringified domain ID, e.g. `{"1": 85, "2": 70}`. Supports any number of domains. |

**RLS:** enabled. Policy `auth.uid() = user_id` for SELECT, INSERT, UPDATE, DELETE.

**Indexes:** `(user_id)`, `(user_id, cert_code)`, `(attempted_at)`.

---

### `attempt_questions`

One row per question shown in an attempt. Used for History review and `domain_progress` recalculation.

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | Not a key: the primary key was removed on 2026-12-15 (see below). |
| `attempt_id` | `uuid` FK | References `exam_attempts(id)`, cascade on delete. NULL for Domain Practice rows (no parent exam). |
| `user_id` | `uuid` FK | References `auth.users(id)`, cascade on delete. Denormalised for RLS efficiency. The user_id cascade is load-bearing: Domain Practice rows have `attempt_id = NULL`, so the attempt_id cascade never reaches them. |
| `cert_code` | `text` NOT NULL | |
| `question_id` | `text` NOT NULL | e.g. `'CLF-D3-0142'` |
| `domain_id` | `integer` NOT NULL | 1-N (any positive integer) |
| `user_answer` | `text` | Comma-joined option keys for multi-answer |
| `correct_answer` | `text` NOT NULL | Same encoding |
| `is_correct` | `boolean` NOT NULL | |
| `was_flagged` | `boolean` NOT NULL DEFAULT `false` | User flagged for review during exam |
| `created_at` | `timestamptz` DEFAULT `now()` | When the answer was saved |

**RLS:** enabled. `auth.uid() = user_id`.

**Indexes:** `(attempt_id)`, `(user_id, domain_id, cert_code)` for the mastery query in `useSpacedRepetition`, and `(user_id, created_at DESC) WHERE user_id IS NOT NULL`.

Two older indexes were dropped on 2026-11-26 because nothing needed them: `idx_aq_user_question` `(user_id, question_id)` had never been used, and `idx_aq_user_domain` `(user_id, domain_id)` repeated the start of `(user_id, domain_id, cert_code)`, which serves the same lookups. To restore them: `create index concurrently idx_aq_user_question on public.attempt_questions (user_id, question_id);` and `create index concurrently idx_aq_user_domain on public.attempt_questions (user_id, domain_id);`

The primary key `attempt_questions_pkey` on `id` was removed on 2026-12-15 to save space: in the table's whole life only 21 reads used it, no foreign key points at `attempt_questions`, and no page looks a row up by `id`. Do not turn on Realtime for this table while it has no primary key, or deletes fail. To restore it: `alter table public.attempt_questions add constraint attempt_questions_pkey primary key (id);` (needs free space about the size of the index and pauses saves for a few seconds while it builds).

---

### `domain_progress`

One row per `(user_id, cert_code, domain_id)`. Materialised view of attempt_questions, recomputed after each exam.

| Column | Type | Notes |
|---|---|---|
| `user_id` | `uuid` FK | References `auth.users(id)`, cascade on delete |
| `cert_code` | `text` NOT NULL | |
| `domain_id` | `integer` NOT NULL | |
| `questions_attempted` | `integer` NOT NULL | Unique question count |
| `questions_correct` | `integer` NOT NULL | Unique correct count |
| `mastery_percent` | `numeric` NOT NULL | 0-100, `questions_correct / cert.domains[domain_id].questionCount * 100` |
| `updated_at` | `timestamptz` NOT NULL | |

Primary key: `id` (uuid). The app's upsert conflict target is the separate UNIQUE constraint
`(user_id, domain_id, cert_code)`. (Corrected 2026-07-02 against live prod via `pg_constraint`:
this doc previously claimed the composite was the primary key - that layout exists on the TEST
project, not on prod.)

**RLS:** enabled. `auth.uid() = user_id`.

> **Resolved schema gotcha (found 2026-06-12, fixed by 2026-07-02):** production used to carry a
> CLF-era check constraint `domain_progress_domain_id_check` that rejected `domain_id = 5`, so AIF-C01
> domain-5 progress upserts failed silently. Confirmed fixed on prod (verified via
> `pg_get_constraintdef`): the constraint now reads `CHECK (domain_id >= 1)`, which allows domain 5
> (and any future domain). No further action needed.

---

### `platform_stats`

Single-row singleton table with aggregate counters. Trigger-maintained on insert only (see Triggers below), via the shared `increment_platform_stat()` function. It never decrements, so it does not correct itself when a user is deleted.

| Column | Type | Notes |
|---|---|---|
| `id` | `text` PK | Always `'singleton'` |
| `total_users` | `integer` NOT NULL | |
| `total_questions_answered` | `integer` NOT NULL | |
| `total_exams_attempted` | `integer` NOT NULL | |
| `total_exams_passed` | `integer` NOT NULL | |

**RLS:** SELECT allowed for `anon` and `authenticated`.

**`increment_platform_stat(text, integer)`:** `SECURITY DEFINER`, owned by `postgres`. Since 2026-11-26 `EXECUTE` is revoked from `anon`, `authenticated` and `PUBLIC`, so a visitor can no longer change the counters through the Data API. The owner `postgres` keeps the right, and so do the trigger functions below, because they are `SECURITY DEFINER` functions owned by `postgres`. A fourth function, `on_question_answered()`, also calls it but no trigger uses it.

> **Corrected 2026-07-02:** this table is the owner's private all-time cumulative
> counter, not a page data source - no runtime code reads it. This note previously
> said "the public stats page reads it"; that stopped being true once the Stats
> page footer moved to `get_public_totals()` (see RPC functions below), which
> counts live rows directly and therefore self-corrects after account deletions,
> unlike this table.

---

## Views

### `question_mastery`

Read-only computed view that joins `attempt_questions` with derived per-question stats (correct streak, last seen, mastered status, weighted draw weight). Consumed by the `useSpacedRepetition` hook.

**Security mode:** `SECURITY INVOKER` (so RLS on the underlying tables is enforced through the view). This is important - the default `SECURITY DEFINER` would bypass RLS. If you recreate this view, ensure:

```sql
ALTER VIEW public.question_mastery SET (security_invoker = true);
```

---

## RPC functions

### `get_public_exam_stats()`

Returns aggregated per-cert stats (pass rates, avg scores, domain difficulty, recent passes) as JSON.

- `SECURITY DEFINER` (intentional, only exposes aggregates).
- `SET search_path = public`.
- Reads `exam_attempts.domain_scores` JSONB and aggregates dynamically (no per-cert hardcoding).
- Used by the Stats page.

Full source: see `src/pages/_Stats.tsx` for the call site. If you change the function signature, update the `CertStats` and `DomainStat` interfaces in that file.

---

### `get_public_totals()`

Returns live site-wide totals as JSON: `{ total_users, total_questions_answered }`. Both fields are a plain `count(*)` on `auth.users` and `public.attempt_questions` respectively, so - unlike the `platform_stats` singleton above - the numbers self-correct after account deletions.

- `SECURITY DEFINER` (the only way to read `auth.users` from the client; RLS otherwise blocks it entirely).
- `SET search_path = ''` (empty - stricter than `get_public_exam_stats()`, which uses `public`).
- `LANGUAGE sql`, not `plpgsql` (a single query, no procedural logic needed).
- Granted to `anon, authenticated` only (no `service_role` grant).
- Used by the Stats page footer, below the per-cert cards.

Full source: see `src/pages/_Stats.tsx` for the call site. If you change the function signature, update the `PublicTotals` interface in that file. The client validates the returned shape before rendering it, so a missing/null field - or the function simply not existing yet on an env - hides the footer instead of breaking the page.

---

## Triggers

- After `INSERT` on `exam_attempts`: increment `platform_stats.total_exams_attempted` and `total_exams_passed` (if passed).
- After `INSERT` on `attempt_questions`: increment `platform_stats.total_questions_answered`.
- After `INSERT` on `auth.users`: increment `platform_stats.total_users`.

---

## Edge Functions

### `delete-account` (`supabase/functions/delete-account/index.ts`)

Self-service GDPR "right to erasure" backing the **Delete account** button on `/account`.
RLS lets a user delete their own data rows but cannot remove the `auth.users` row itself
(only the service_role can), so deletion runs server-side. The function authenticates the
caller from their forwarded JWT (it deletes ONLY that caller's own `auth.uid()`, never an id
from the request body), deletes their `attempt_questions`, `exam_attempts`, and
`domain_progress` rows, then deletes the `auth.users` row.

The data tables now carry `ON DELETE CASCADE` FKs to `auth.users(id)` (see
`supabase/sql/delete-account-cascade.sql`), so deleting the auth row alone erases the data;
the explicit per-table deletes in the function are kept as defence-in-depth. `question_mastery`
is deliberately NOT in the delete list - it is a read-only VIEW over `attempt_questions`
(below), so erasing `attempt_questions` empties it. `platform_stats` is excluded too (a public
aggregate, not personal data). Apply the cascade SQL to a project before relying on it for
deletion; verify with `node scripts/verify-delete-cascade.mjs`.

**Deploy (owner, one-time):**

```
supabase functions deploy delete-account --project-ref <project-ref>
```

Supabase injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` into
the function runtime automatically - no extra secrets to set. Until it is deployed, the
`/account` Delete button surfaces an error that falls back to the email-based erasure path
(still GDPR-compliant), so the UI degrades gracefully. The data **export** button on
`/account` needs no function (it reads the user's own RLS-scoped rows directly).

---

## Authentication

- Email/password sign-up enabled.
- GitHub OAuth enabled.
- Email templates customised - see `supabase/email-templates/*.html` and `supabase/email-templates/README.md`.
- Site URL set to `https://www.cloudcertprep.io`; redirect URLs include `https://www.cloudcertprep.io/**`.

---

## How schema changes are made today

The live Supabase database is the **source of truth**. Schema changes happen manually via the **Supabase Dashboard SQL Editor**. When you change the schema:

1. Run the SQL in the Supabase SQL Editor.
2. Update this README in the same PR so the documentation stays in sync.
3. Mention the SQL in the PR description so reviewers can copy-paste it into their own Supabase instance.

A reference sketch of the schema previously lived at `supabase/migrations/00001_initial_schema.sql`. It was deleted because it was non-authoritative; its `question_mastery` view and `get_public_exam_stats()` RPC had two named divergences from production that would silently degrade Domain Practice and the Stats page on a fresh apply.

If we ever outgrow this approach, the next step is to adopt the [Supabase CLI](https://supabase.com/docs/guides/cli/local-development#database-migrations) and generate a canonical migration from the live database.
