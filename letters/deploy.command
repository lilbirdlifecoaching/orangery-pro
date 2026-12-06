#!/bin/bash
# Orangery Letters: deploy or update. Double-click this file in Finder.
# Safe to run again: it skips anything that's already set up.
cd "$(dirname "$0")" || exit 1

say_step() { printf "\n\033[1;38;5;208m▸ %s\033[0m\n" "$1"; }
finish() { printf "\n%s\n\nPress Return to close this window." "$1"; read -r _; exit "${2:-0}"; }

clear
echo "Orangery Letters: deploying your newsletter to Cloudflare"

if ! command -v npx >/dev/null 2>&1; then
  echo
  echo "Node.js isn't installed on this Mac yet. It's free and takes a minute:"
  echo "  1. The download page will open now. Choose the macOS installer (LTS)."
  echo "  2. Run it, then double-click deploy.command again."
  open "https://nodejs.org/en/download"
  finish "Install Node.js, then run this again." 1
fi

say_step "Installing the deploy tool"
npm install --no-audit --no-fund --loglevel=error || finish "Install failed. Send Claude a screenshot of this window." 1

say_step "Checking your Cloudflare sign-in"
npx wrangler whoami 2>/dev/null | grep -q "associated with the email" || npx wrangler login || finish "Cloudflare sign-in didn't complete. Run this again." 1

say_step "Updating the database"
npx wrangler d1 migrations apply orangery-letters --remote || finish "Database update failed. Send Claude a screenshot of this window." 1

say_step "Copying the Greenhouse page into the Worker"
cp ../greenhouse/index.html src/greenhouse.html || finish "Couldn't copy greenhouse/index.html. Send Claude a screenshot of this window." 1

say_step "Deploying the Worker"
npx wrangler deploy || finish "Deploy failed. Send Claude a screenshot of this window." 1

SECRETS="$(npx wrangler secret list 2>/dev/null)"

if ! grep -q '"ADMIN_TOKEN"' <<<"$SECRETS"; then
  say_step "Studio password"
  echo "Choose the password you'll use to sign in to the Letters studio."
  echo "Make it long, and save it in your password manager. (Typing stays hidden.)"
  npx wrangler secret put ADMIN_TOKEN || finish "Couldn't save the password. Run this again." 1
fi

if ! grep -q '"RESEND_API_KEY"' <<<"$SECRETS"; then
  say_step "Resend API key"
  echo "In Resend: API Keys → Create API key → name it 'Orangery Letters',"
  echo "permission 'Sending access', domain 'orangery.pro'. Copy it and paste it here."
  open "https://resend.com/api-keys"
  npx wrangler secret put RESEND_API_KEY || finish "Couldn't save the Resend key. Run this again." 1
fi

if ! grep -q '"INGEST_TOKEN"' <<<"$SECRETS"; then
  say_step "Creating a private key for your 5 Voices pipeline"
  KEY="$(openssl rand -hex 24)"
  printf '%s' "$KEY" | npx wrangler secret put INGEST_TOKEN >/dev/null || finish "Couldn't save the 5 Voices key. Run this again." 1
  printf '%s\n' "$KEY" > 5voices-key.txt
  chmod 600 5voices-key.txt
  echo "Saved to letters/5voices-key.txt (only needed when setting up the Apps Script)."
fi

finish "All done. Tell Claude you're finished."
