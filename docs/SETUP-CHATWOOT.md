# Chatwoot setup

## Automated (default)
`bash scripts/bootstrap-chatwoot.sh` runs a small Ruby script inside the Chatwoot container (`rails runner`) that:
- creates the account and an administrator (`CHATWOOT_ADMIN_EMAIL` / `CHATWOOT_ADMIN_PASSWORD`, also Super Admin),
- finishes the first-run installation onboarding,
- turns off public sign-up (`ENABLE_ACCOUNT_SIGNUP=false` in the env and the installation config),
- writes `CHATWOOT_ACCOUNT_ID` and the admin's `CHATWOOT_API_TOKEN` into `.env`.

Then `pnpm setup:chatwoot` creates the API inbox "WhatsApp (WAHA)", the agent bot "MaalDost AI" (outgoing URL `http://n8n:5678/webhook/maaldost-agent`), connects them, creates the labels `ai-handled`, `needs-human`, `animal-health`, `order`, `payment`, `complaint`, and writes `CHATWOOT_INBOX_ID`, `CHATWOOT_INBOX_IDENTIFIER`, `CHATWOOT_BOT_TOKEN`. `pnpm setup:waha` points the inbox webhook at WAHA.

## Manual alternative
1. Open http://localhost:3001 → the onboarding screen → create the admin account.
2. Profile settings (bottom-left avatar) → *Access Token* → copy into `.env` as `CHATWOOT_API_TOKEN`.
3. Super Admin console (`/super_admin`) → Settings → disable "Enable account signup" (or keep `ENABLE_ACCOUNT_SIGNUP=false`).
4. Run `pnpm setup:chatwoot` and `pnpm setup:waha` as above.

## Notes
- **Private-network webhooks:** Chatwoot 4.x blocks webhooks to private IPs ("Hostname 'n8n' has no public ip addresses"). The compose file sets `SAFE_FETCH_ALLOW_PRIVATE_NETWORK=true` on Chatwoot so the agent bot (n8n) and inbox (WAHA) webhooks work on the compose network.
- **Staff and vet agents:** Settings → Agents → add staff (and the vet). Put each agent's numeric id in the MaalDost user's "Chatwoot agent id" (Settings → Staff users) so handoffs auto-assign.
- **If the bot fails,** Chatwoot marks the conversation open by itself ("…due to an error with the agent bot"), so a human sees it.
