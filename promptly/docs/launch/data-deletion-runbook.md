# Data deletion runbook (server + RevenueCat)

**For:** the founder, when a user e-mails support asking to delete their data.
**Promise in the privacy policy:** the user e-mails support with the anonymous purchase ID shown in
Settings › Privacy & data, and we delete what the server and RevenueCat hold for it, and the support
e-mails if asked, **within 30 days**.
**Technical details:** `docs/architecture/ai-proxy.md`, "Deletion requests".

---

## 0. Before you start: does the server hold anything?

If AI features have never been available to users (the Worker was never deployed, or `AI_ENABLED`
was never `true` for real users), the server holds nothing about anyone. Skip to step 4 (RevenueCat)
and reply with template B.

## 1. One-time setup: the admin token

Do this once, from your own computer, in the `server/` folder of the repo, after the Worker exists
(deploying needs your approval anyway).

1. Generate a random token:
   ```sh
   openssl rand -hex 32
   ```
   This prints 64 characters. Save them **only** in your password manager. Never paste the token
   anywhere else: not in chat (including AI assistants), e-mail, the repo, a notes file, a ticket or a
   screenshot.
2. Store it in Cloudflare as a secret:
   ```sh
   npx wrangler secret put ADMIN_TOKEN
   ```
   Paste the token when wrangler asks for it. Wrangler does not echo it.
3. Clear your clipboard.

Notes:
- With no `ADMIN_TOKEN`, or one shorter than 32 characters, the deletion route does not exist (it
  answers like any unknown address). That is the safe default.
- Leaked or unsure? Run `npx wrangler secret put ADMIN_TOKEN` again with a new token, and the old one
  stops working. To switch the route off entirely: `npx wrangler secret delete ADMIN_TOKEN`.

## 2. When a deletion request arrives

1. Note the date the e-mail arrived. The 30 days start then. Aim to finish within a few days.
2. Copy the purchase ID from the e-mail exactly. It usually looks like
   `$RCAnonymousID:` followed by letters and digits. Remove spaces or line breaks the mail client added.
3. If the message has no ID, reply with template C. Do not try to guess or search for it.

## 3. Send the deletion request (server)

From your own computer, in a terminal:

```sh
# Paste the token from your password manager; nothing is shown and it is not saved in shell history.
read -rs ADMIN_TOKEN

curl -sS -X POST "https://<your-worker-host>/admin/delete-user" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "content-type: application/json" \
  -d '{"userId": "PASTE-THE-ID-HERE"}'

unset ADMIN_TOKEN
```

- Replace `<your-worker-host>` with the Worker's address (the same one the app uses for AI).
- Keep the **single quotes** around the `-d` part: the ID starts with `$`, and inside double quotes
  the shell would change it.
- The ID goes in the body, never in the address, so it does not end up in URL logs.

What the answer means:

| Answer | Meaning | What to do |
|---|---|---|
| `{"erased":true}` (200) | Done. Everything the server held for the ID is deleted. Same answer if it held nothing. | Go to step 4. |
| `{"error":"unauthorized"}` (401) | Wrong token, **or** the route is switched off (see below: the two look identical). | Check the token in your password manager. Never send it to anyone for help. If you are sure it is right, check that the route is on (below). |
| `{"error":"invalid_user_id"}` (400) | The ID is not in the app's format (typo, spaces, cut off). | Re-copy it; if still wrong, ask the user (template C). |
| `{"error":"not_found"}` (404), `{"error":"temporarily_unavailable"}` (503) or `{"error":"integrity_not_enforced"}` (503) | The route is switched off: `ADMIN_TOKEN` is not set (or too short). The answer depends on how the AI switches are set, not on your token. | Do step 1. |
| `{"error":"erase_failed"}` (503) | A temporary storage error. | Send the same request again; repeating is safe. |

Sending the same request twice is harmless.

**401 and you are sure the token is right?** A switched-off route also answers 401 `unauthorized`
(this curl sends no app user ID, and the public API answers that way), so the answer alone cannot tell
you which case you are in. In the `server/` folder run:

```sh
npx wrangler secret list
```

If `ADMIN_TOKEN` is not in the list, or you are not sure the stored token is the full 64 characters,
redo step 1 with a new token and send the request again. This also applies after the Worker was
deployed under a new name: secrets belong to one Worker.

**If the user is still using the app:** a device-check registration or AI request that runs at the
same moment as the deletion is handled (the server either includes it in the deletion or undoes it),
but an AI request already in progress can start new usage counters right after. If you want the
counters to stay empty, ask the user to stop using AI features before you send the request.

**What this deletes:** AI request counters (monthly, lifetime, credit packs), the cached plan, the
device-check keys and their records, pending device-check challenges, and the link between a device
key and this ID.
**What it does not touch, and why:** per-IP daily counters (no ID in them, deleted daily anyway) and
the global daily spend totals (sums with no ID). Cloudflare's own platform logs, if you turned them on
in the dashboard, follow the account's log settings, not this route.

## 4. Delete the customer in RevenueCat

RevenueCat keeps its own record for the same ID (purchase history, entitlements). The Worker cannot
delete it. In the RevenueCat dashboard, find the customer by the same ID and delete the customer.

- Follow RevenueCat's current documentation for where the option is and what deletion does; the
  dashboard changes over time, so this runbook does not describe the screens.
- The purchase itself stays with Apple / Google. Before the first time, read what RevenueCat says about
  restoring purchases after a customer is deleted, so your reply to the user is accurate.

## 5. Reply to the user

Send the reply after steps 3 and 4 are done. Do not ask for anything else (no name, no receipts).

**Template A: data deleted**
> Thanks for your message. We have deleted the data our server held for the purchase ID you sent
> (AI usage counters and device-check records), and the purchase record our purchase processor
> (RevenueCat) held for it. Your scripts and recordings were never on our server; they are stored on
> your phone, and in your phone's backups if you have them turned on, and you can remove them from the
> phone in Settings › Privacy & data › Delete all. If you keep using AI
> features in the same app install, new usage counters start again under the same ID.

**Template B: server never held data**
> Thanks for your message. AI features have not been available in your version, so our server holds
> no data about you. We have deleted the purchase record our purchase processor (RevenueCat) held for
> the purchase ID you sent. Your scripts and recordings are stored on your phone, and in your phone's
> backups if you have them turned on, and you can remove them from the phone in Settings › Privacy & data ›
> Delete all.

**Template C: ID missing or unreadable**
> Thanks for your message. To find the data, we need the anonymous purchase ID: open Promptly, go to
> Settings › Privacy & data, copy the ID shown there, and send it in a reply to this e-mail.

Adjust template A if you skipped step 4 for a reason, so it says only what was actually done.

## 6. Afterwards

- Keep a minimal record that the request was handled: date received, date done. You do not need to
  copy the ID anywhere else to do that.
- The privacy policy says support e-mails are kept until the user asks to delete them, and are then
  deleted within 30 days. If the request covers "everything you have about me" or names the e-mails,
  delete the whole thread too, after sending the reply: from the inbox, from Sent and from the trash.

## Open points (founder decisions)

- **Deleting resets AI allowances.** The counters are what the server holds, so deleting them also
  gives that ID a fresh monthly or lifetime AI allowance. If the same ID asks repeatedly, that may be an
  attempt to reset limits. Decide how to handle repeated requests before launch.
- **Anyone who has an ID can ask.** The ID is only shown inside the app, so in practice the requester
  is the user. Deleting someone else's ID by mistake only resets that ID's counters and device-check
  link; no scripts or recordings are on the server.
- **Device check after deletion (iOS).** The install's registered device key is deleted too. The app
  sets up a new key only after the server refuses a request with `integrity_required` (free users
  under `enforce`, or everyone with `PAID_REQUIRES_INTEGRITY=true`). A paying user under `enforce`
  without that flag keeps getting answers but counts as unverified (capped per day) until the app
  re-registers. Not tested on a device.
- Not yet done end to end against the deployed Worker: only local tests and a local `wrangler dev`
  check (2026-12-13).
