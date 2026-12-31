# Supabase Schema Contract

This file documents the database contract used by the app and the Edge
Functions. Structural changes and policy changes should be added as SQL files
under `supabase/migrations/`.

## Security Model

- Browser clients use the anon key for reads only.
- Writes to `seasons`, `registrations`, and `members` are blocked for
  `anon` and `authenticated` roles.
- Write operations go through Edge Functions using the service role key:
  - `activity-admin`: organizer-only activity create/update/delete.
  - `registration-action`: LINE-verified registration changes and organizer
    registration administration.
  - `member-profile`: LINE-verified member sync and profile updates.
- New members receive `approved_at = null`; `registration-action` rejects their
  registration changes until an organizer approves them through `member-profile`.
  The organizer list and approval actions verify the LINE identity and role on
  every request.
  When a new member row is created (the application is submitted),
  `member-profile` pushes a review reminder to the LINE notify group
  (`LINE_CHANNEL_ACCESS_TOKEN_SUB`, `LINE_GROUP_ID_NOTIFY`, optional `LIFF_ID`
  for the review link); a failed push never fails the application.
  The `sync` action also returns `pendingApprovalCount` (members with
  `approved_at is null`) to organizers only; other roles always receive `0`.
- `count_past_participations` is callable only by the service role. The browser
  requests its own count through `member-profile`, which derives the member ID
  from the verified LINE access token.
- Browser roles read activity metadata and occupancy. Named public rosters are
  scoped to the selected session or the season signup page. They expose display
  names, photos, roster gender, ordering fields, and season-specific pseudonyms.
  Ended rosters, payment fields and individual records require verified ownership
  or organizer authorization.
- Realtime sends only a season ID and revision. The client refreshes its
  authorized roster when the revision changes.
- Registration writes use Taiwan time and the site's one-hour session end
  grace period. Organizers retain historical correction permissions. Payment
  requests specify the desired Boolean state and competing writes use commit order.
- JSON request size is capped at 64 KiB and registration guest arrays at
  100 entries. Existing membership and capacity rules also apply.

## Normalized-write Rollout

After v3 `activity-admin` and `registration-action` Edge Functions have passed
production validation, `20260918000000_retire_legacy_collection_columns.sql`
removes the old collection columns, fallback triggers, and v2 RPCs. The later
participant-cancellation migration removes the temporary archive as well.

## Local development login

The disposable Supabase project in `.env.development` accepts the shared
`dev-user-001` test account if that row exists in `members`. Keep its role and
approval status appropriate for the scenario under test. Anyone who can reach
that project's API can act as the test account. Use disposable data there.
Leave changes made with the shared account skip LINE group notifications.

## Web Push (promotion notices)

Members can enable browser notifications from the side menu. The browser's
Web Push subscription is stored in `push_subscriptions` through
`member-profile` (`push-config` returns the VAPID public key, `push-subscribe`
upserts by endpoint and keeps the 10 newest per member, `push-unsubscribe`
deletes the caller's own endpoint). Endpoints are accepted only for known push
services (FCM, Apple, Mozilla, Windows).

When a leave triggers the LINE group leave reminder, `registration-action`
also compares the session roster before and after the leave and sends a Web
Push to each member who, or whose guest, moved from the waitlist into a
confirmed place, including the member who took the leave when their own guest
moves up. Every organizer with a subscription also gets a roster change
summary (who left, who moved up, remaining vacancy). A failed push is logged and never fails the leave; a
subscription the push service reports as gone (404/410) is deleted.

Function secrets: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (base64url P-256
key pair, e.g. from `npx web-push generate-vapid-keys`) and optional
`VAPID_SUBJECT` (an `https:` or `mailto:` contact). Without the keys the
feature reports itself as unavailable and nothing is sent. Changing the key
pair invalidates every stored subscription.

Deploy `activity-admin`, `member-profile` and `registration-action` to that
project, run `npm.cmd run dev` and open `http://localhost:5173/baplcp-signup/`.
The Vite development page signs in automatically when configured for this
project. If the account is unavailable, the local page stays in guest mode.
The frontend and Edge Functions share the explicit project check in
`functions/_shared/local-dev-project.ts`. Hosted builds use LINE login.

The old `LOCAL_DEV_PROJECT_REF`, `LOCAL_DEV_AUTH_TOKEN` and `ALLOW_DEV_ADMIN`
settings can be removed.

## Notification scheduler

Provision a random `CRON_SECRET` in the Edge Function secrets and store the
same value in the scheduler's secret store (Supabase Vault for pg_cron).
Configure both `notify-registration-open` and `notify-activity-reminder` jobs
to send POST requests with the `x-cron-secret` header. Configure the scheduler
and provision the secret before deploying the protected functions. A missing
secret disables the endpoints. Keep the secret out of job SQL and logs.

Scheduled deliveries use a unique event key, a two-minute work lease and a
stable LINE retry key with at most four attempts. Registration-opening warnings
expire at the opening time. Other pending messages expire 15 minutes after
enqueue. Inspect `notification_deliveries` using service-role access for failed
deliveries and their attempt counts. Payloads are cleared on completion.

Coordinate the December 4 migrations, Edge Functions and browser release in the
same maintenance window. The privacy migration revokes the legacy roster
reads. The scheduler headers and function secrets must be ready before the
notification functions deploy. Use `psql -f tests/review-migrations.sql` against
an empty PostgreSQL database to exercise the review migration fixture.

## Tables

### `seasons`

Primary key:

- `id bigint`

Fields used by the app:

- `game_type text`
- `title text`
- `location text`
- `start_time time without time zone`
- `end_time time without time zone`
- `season_fee_per_session numeric`
- `season_half_year_fee_per_session numeric`
- `pickup_fee_per_session numeric`
- `ac_fee numeric`
- `single_capacity integer`
- `season_enabled boolean`
- `season_include_ac boolean`
- `season_total_fee numeric`
- `season_half_year_total_fee numeric`
- `season_capacity text`
- `season_open_date date`
- `season_open_time time without time zone`
- `season_deadline_type text`
- `season_close_date date`
- `season_close_time time without time zone`
- `season_late_enabled boolean` — whether the late-quarter plan is open for signup
- `season_late_total_fee numeric` — late-quarter total, priced with `season_fee_per_session`
- `season_late_open_date date`
- `season_late_open_time time without time zone`
- `season_late_deadline_type text`
- `season_late_close_date date`
- `season_late_close_time time without time zone`
- `pickup_label text`
- `pickup_open_days_before integer`
- `pickup_open_time time without time zone`
- `pickup_deadline_type text`
- `pickup_close_days_before integer`
- `pickup_close_time time without time zone`
- `reminder_enabled boolean`
- `reminder_days_before integer`
- `reminder_time time without time zone`
- `ac_enabled boolean`
- `created_at timestamptz`

Normalized tables:

- `activity_dates` is the canonical table for activity dates. Its `season_id`
  foreign key points to `seasons`. Removing a date from the admin editor
  permanently removes that date and its associated registrations, guests, and
  season attendance states.

### `registrations`

Primary key:

- `id uuid`

Fields used by the app:

- `season_id bigint`
- `member_id uuid` — required foreign key to `members.id`
- `cancelled_at timestamptz, nullable` — the member's cancellation time; a
  null value means this member is currently registered.
- `paid_court boolean`
- `paid_ac boolean`
- `season_plan text, nullable` — `'quarter'` (一季), `'late-quarter'` (後季) or
  `'half-year'` (半年) for a season registration; it is always null for pickup
  registrations.
- `activity_date_id bigint, nullable` — canonical pickup reference. A null
  value identifies a season registration. For pickup rows, the composite
  foreign key `(activity_date_id, season_id)` requires the date to belong to
  the same season; deleting that date cascades to its pickup registrations.
- `created_at timestamptz`

Database invariants:

- One uncancelled pickup registration per `(season_id, activity_date_id, member_id)`.
- One uncancelled season registration per `(season_id, member_id, season_plan)`
  where `activity_date_id is null`. A member may hold several season plans for
  the same season only when their ranges do not overlap
  (`season_plans_overlap`), e.g. quarter + late-quarter; the
  `registrations_prevent_overlapping_season_plans` trigger rejects overlaps with
  `season_plan_overlap`.
- A season registration has one valid `season_plan`; a pickup registration has
  no `season_plan`.
- Each row is exactly one member's self-registration; `created_at` is its
  registration time. A later registration creates a new row rather than
  reusing a cancelled row.
- `write_registration_v3` locks the season while it writes. `single_capacity`
  only separates confirmed players from waitlisted players; it never blocks a
  pickup registration. `season_capacity` remains the hard enrollment limit.
- A season plan only covers the activity dates inside its own range, decided by
  `season_plan_covers_date(season_plan, activity_date, quarter_cutoff)` with the
  cutoff from `activity_season_quarter_cutoff(season_id)`: the quarter plan
  covers the three calendar months from the first date, the late-quarter plan
  covers the rest, and the half-year plan covers every non-null date. A null
  activity date is never covered by any plan. Member lists,
  per-date capacity, session occupancy, attendance totals and reminders all use
  that rule, so a quarter member does not occupy a later date.
- `set_season_registration_date_status_v3` also enforces this range before it
  stores a leave or rejoin state, so a plan cannot have a date status outside
  its covered sessions.
- Season capacity is only shared between plans whose ranges overlap
  (`season_plans_overlap`): quarter and late-quarter do not compete for the same
  seats, half-year competes with both.

The frontend imports the pure plan rules from
`supabase/functions/_shared/season-plan.ts`; the database functions remain the
final authority. Shared boundary cases are in `tests/season-plan-contract.json`.
Run `npm run test:season-plan`; set
`SEASON_PLAN_TEST_DATABASE_URL` to a migrated test database and install `psql`
to include the database assertions.

Normalized tables:

- `registration_guests` is the canonical per-guest participation table. It
  belongs directly to a `season_id`, `activity_date_id`, and `invited_by`
  member—not a registration row. `created_at` is the invitation time and a
  rejoin creates a new row.
- `season_registration_date_statuses` is the canonical season-member
  leave/rejoin state per activity date.
- These normalized tables have RLS enabled. Browser roles can read guests
  through their activity relation; only `service_role` can
  execute the normalized-write RPCs.
- Browser read services and scheduled notification functions query the
  normalized tables.

### `members`

Primary key:

- `id uuid`

Fields used by the app:

- `user_id text unique`
- `role text`
- `display_name text`
- `picture_url text`
- `gender text`
- `approved_at timestamptz` — existing members were backfilled; null means pending administrator review
- `created_at timestamptz`
- `updated_at timestamptz`

Roles:

- `organizer`
- `engineer`
- `member`

### `push_subscriptions`

One row per browser that enabled notifications. RLS is enabled with no
policies; only the service role reads or writes it.

- `id uuid` primary key
- `member_id uuid` → `members.id` (cascade delete)
- `endpoint text unique` — push service URL
- `p256dh text`, `auth text` — browser encryption keys (base64url)
- `created_at timestamptz`

## Migration Index

- `20261112160000_add_member_approval.sql`: marks existing members approved and leaves new accounts pending administrator review.

- `20260520000000_lock_member_registration_writes.sql`: blocks direct anon
  writes to `members` and `registrations`.
- `20260520001000_lock_activity_writes.sql`: blocks direct anon writes to the
  season table (named `activities` before the later rename).
- `20260520002000_enforce_registration_consistency.sql`: unique active
  registration indexes and capacity trigger.
- `20260520003000_persist_partial_cancellations.sql`: persisted partial
  cancellation snapshots.
- `20260520004000_sync_guest_count_with_guests.sql`: derives `guest_count`
  from `guests`.
- `20260520005000_version_public_rls_policies.sql`: RLS read policies and
  write revokes.
- `20260605000000_restrict_public_member_registration_reads.sql`: introduced
  temporary narrow public read views for member and registration data.
- `20260605001000_restore_public_member_registration_reads.sql`: restores
  base-table public reads after removing the public view mode.
- `20260623002000_add_season_plan_to_registrations.sql`: adds `season_plan`
  column to `registrations` for recording whether a season member chose 一季 or 半年.
- `20260623003000_add_leave_times_to_registrations.sql`: adds `leave_times`
  column to `registrations` to record the ISO timestamp when each season leave was submitted.
- `20260623004000_add_member_pickup_summary_view.sql`: creates `member_pickup_summary`
  view that aggregates pickup registration dates and count per member per activity.
- `20260827000000_normalize_activity_registration_collections.sql`: adds
  normalized activity-date, guest, attendance-state, and cancellation-event
  tables; backfills legacy data without deleting source columns; and keeps the
  two representations synchronized during the application cutover.
- `20260827001000_allow_normalized_public_reads.sql`: grants browser read
  policies on normalized tables that mirror the existing public base-table read
  model; writes remain restricted to Edge Functions.
- `20260907000000_add_normalized_write_rpcs.sql`: introduces service-role-only
  RPCs that write normalized data as the canonical representation and update
  legacy columns in the same transaction. Legacy writers remain supported
  during Edge Function deployment through trigger guards.
- `20260916000000_normalize_registration_integrity_rules.sql`: derives
  `guest_count` from `registration_guests` for canonical writes, counts season
  capacity from normalized guests, and adds the canonical pickup uniqueness
  index while retaining legacy trigger and index fallbacks.
- `20260917000000_prepare_legacy_collection_retirement.sql`: archives legacy
  collection values, introduces normalized-only v3 write RPCs, and switches
  registration identity and season capacity rules to `activity_date_id`.
- `20260918000000_retire_legacy_collection_columns.sql`: verifies archive
  coverage, then removes legacy collection columns, fallback triggers, old
  indexes, and v2 RPCs.
- `20260919000000_drop_member_pickup_summary_view.sql`: removes the unused
  `member_pickup_summary` reporting view.
- `20260920000000_authorize_activity_writes_in_rpc.sql`: moves organizer
  authorization for activity create, update, and delete into service-role-only
  RPCs so each production action uses one database request.
- `20260921000000_authorize_activity_ac_update_in_rpc.sql`: moves organizer
  authorization for the admin AC toggle into a service-role-only RPC.
- `20260927000000_use_native_activity_date_time_types.sql`: converts activity
  calendar-date and wall-clock-time fields from legacy text storage to native
  PostgreSQL `date` and `time without time zone` types.
- `20260928000000_add_past_participations_rpc.sql`: counts a member's past
  pickup and season participation in one database query.
- `20260929000000_add_notification_candidate_rpcs.sql`: filters scheduled
  registration-open and reminder notification candidates in the database.
- `20260930000000_keyset_group_activity_sessions.sql`: replaces offset paging
  in the group session list with date-aware keyset pagination.
- `20260931000000_optimize_member_season_status_sync.sql`: avoids member
  writes when a registration cannot change season membership.
- `20260932000000_optimize_season_capacity_trigger.sql`: skips unnecessary
  pickup locks and shortens the season-capacity check.
- `20260933000000_fix_past_participation_season_plan.sql`: limits one-season
  attendance totals to the first three calendar months of the activity.
- `20260934000000_count_completed_today_participations.sql`: includes today's
  registrations after the relevant activity has ended.
- `20260935000000_normalize_registration_members.sql`: replaces registration
  profile snapshots with a required `member_id` relationship and moves profile
  images to `members`.
- `20260936000000_remove_transitional_registration_columns.sql`: removes the
  obsolete cancellation source discriminator and timestamp, renames the
  cancellation ordering field, and removes the guest JSON compatibility
  snapshot after normalized fields became the sole application contract.
- `20260937000000_use_participant_cancellation_timestamps.sql`: replaces
  registration status and cancellation snapshots with participant-level
  `cancelled_at` timestamps, adds `registration_guests.invited_by`, and removes
  cached guest counts and legacy collection archives.
- `20260938000000_separate_self_and_guest_participations.sql`: makes every
  registration row one self participant, moves guests to direct activity-date
  participation rows, and removes `self_count` and `self_added_at`.
- `20260939000000_add_end_time_to_reminder_candidates.sql`: returns activity
  `end_time` from the reminder candidate RPC so reminders show the time range.
- `20260940000000_add_atomic_save_registration_action.sql`: combines the
  regular member signup read/write path into one service-role transaction.
- `20260941000000_add_activity_date_id_to_notification_candidates.sql`: returns
  the matching `activity_dates.id` so notification links use the canonical
  activity-date route.
- `20260942000000_schedule_job_run_details_cleanup.sql`: prunes cron job run
  details and HTTP response logs on a schedule.
- `20260943000000_add_late_quarter_season_plan.sql`: adds the late-quarter
  season plan with its own signup window and total fee, constrains
  `registrations.season_plan`, and makes member lists, per-date capacity,
  session occupancy and attendance totals respect each plan's date range.
- `20260946000000_rename_activities_to_seasons.sql`: renames `activities` to
  `seasons` and every direct foreign-key column from `activity_id` to
  `season_id`, including relevant RPC result fields.
- `20260953000000_allow_consecutive_season_plans.sql`: lets a quarter member
  also register the late quarter by making the active season uniqueness
  per plan and rejecting overlapping plans with a trigger.
- `20260954000000_limit_member_guests_to_one.sql`: lowers the per-member guest
  limit to 1 (organizers unlimited). Members who already had more guests may
  keep or reduce them but cannot add more.
- `20260955000000_reclaim_pg_net_response_storage.sql`: removes the redundant
  daily pg_net response cleanup job. If its operational response log has
  already bloated, truncate `net._http_response` manually during low traffic;
  it is intentionally not part of the migration.
- `20260956000000_enforce_registration_activity_date_season.sql`: requires
  every registration to have a season, prevents pickup dates from referencing
  another season, and cascades deleted dates to their pickup registrations.
- `20260957000000_scope_season_plan_to_season_registrations.sql`: stores a
  season plan only on season registrations and makes `write_registration_v3`
  persist null for pickup registrations.
- `20260958000000_enforce_season_leave_plan_coverage.sql`: prevents leave and
  rejoin states from being written for dates outside the season plan's range.
- `20261004164941_allow_second_guest_after_priority_cutoff.sql`: after the
  member-priority cutoff (first Tuesday 23:59 after pickup opens, dates from
  2026-10-01) members may bring a second guest; adds
  `pickup_guest_priority_cutoff` and `pickup_guest_invitation_limit`.
- `20261231000000_add_push_subscriptions.sql`: adds `push_subscriptions` for
  Web Push promotion notices; service-role access only.
