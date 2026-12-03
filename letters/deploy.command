#!/bin/bash
# Orangery Letters: one-time deploy. Double-click this file in Finder.
cd "$(dirname "$0")" || exit 1

say_step() { printf "\n\033[1;38;5;208m▸ %s\033[0m\n" "$1"; }
finish() { printf "\n%s\n\nPress Return to close this window." "$1"; read -r _; exit "${2:-0}"; }

clear
echo "Orangery Letters — deploying your newsletter to Cloudflare"
echo "This takes about 3 minutes. Follow the prompts."

if ! command -v npx >/dev/null 2>&1; then
  echo
  echo "Node.js isn't installed on this Mac yet. It's free and takes a minute:"
  echo "  1. The download page will open now. Choose the macOS installer (LTS)."
  echo "  2. Run it, then double-click deploy.command again."
  open "https://nodejs.org/en/download"
  finish "Install Node.js, then run this again." 1
fi

say_step "1/5  Installing the deploy tool"
npm install --no-audit --no-fund --loglevel=error || finish "Install failed. Send Claude a screenshot of this window." 1

say_step "2/5  Signing in to Cloudflare (a browser tab opens: click Allow)"
npx wrangler whoami 2>/dev/null | grep -q "associated with the email" || npx wrangler login || finish "Cloudflare sign-in didn't complete. Run this again." 1

say_step "3/5  Deploying the Worker"
npx wrangler deploy || finish "Deploy failed. Send Claude a screenshot of this window." 1

say_step "4/5  Studio password"
echo "Choose the password you'll use to sign in to the Letters studio."
echo "Make it long, and save it in your password manager. (Typing stays hidden.)"
npx wrangler secret put ADMIN_TOKEN || finish "Couldn't save the password. Run this again." 1

say_step "5/5  Resend API key"
echo "In Resend: API Keys → Create API key → name it 'Orangery Letters',"
echo "permission 'Sending access', domain 'orangery.pro'. Copy it and paste it here."
open "https://resend.com/api-keys"
npx wrangler secret put RESEND_API_KEY || finish "Couldn't save the Resend key. Run this again." 1

open "https://orangery-letters.cwwq46sn7m.workers.dev/studio"
finish "All done. The studio is opening in your browser. Tell Claude you're finished."
