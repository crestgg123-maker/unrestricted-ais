# Nexus

A responsive AI workspace with OpenRouter-powered model discovery, chat, and image generation. No account is needed to open Nexus; a personal OpenRouter API key is required for billable generation.

## Run locally

1. Create an OpenRouter API key from your OpenRouter account.
2. Copy `.env.example` to `.env` and set `OPENROUTER_API_KEY` to your key.
3. Run `node --env-file=.env server.js`.
4. Open `http://localhost:4173`.

The API key is read by the local server and is never sent to browser JavaScript. Keep the port private; this starter server is intended for personal/local use, not public deployment. Add proper user authentication and production-grade rate limiting before hosting it publicly.

Nexus loads the available text and image model catalogs from OpenRouter. Providers set model availability, pricing, context limits, and usage quotas; there is no promise of unlimited access. Recent conversation history is stored in this browser.