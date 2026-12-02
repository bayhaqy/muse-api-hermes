# muse-api-hermes

OpenAI / Anthropic-compatible local proxy for **muse.ai (Muse Spark)**, tuned to be used as a model inside **[Hermes Agent](https://github.com/NousResearch/hermes-agent)**.
It is a derivative of [`muse-ai-api`](https://github.com/manishkumar1601/muse-ai-api) by Manish (MIT). See [NOTICE](NOTICE).

> Bahasa Indonesia: ringkasan di bagian bawah.

## What this fork adds

| Problem with the plain proxy | What muse-api-hermes does |
|---|---|
| Replies cut short when Muse answers in several messages | All assistant messages of one turn are joined in order (snapshots of the same message id replace each other). The full text is sent once, never half-streamed. Replies ending in `:` or `...` wait longer. |
| Muse cannot use the client's tools (browser, terminal, image generation, files) | **Emulated tool calling** (`src/server/tool-bridge.ts`): when a request has `tools`, a compact protocol is added to the prompt. Muse answers `<tool_call>{"name":..,"arguments":{..}}</tool_call>` and the proxy turns it into real OpenAI `tool_calls` (`finish_reason: "tool_calls"`) in normal and SSE mode. Tool results are replayed as `<tool_response>`. |
| Dead pooled sockets after idle | Zombie connection detection plus one automatic retry on a fresh socket. |
| Proxy dies and nobody notices | `scripts/watchdog.ps1` (silent `.vbs` launcher, `install-watchdog.ps1`) checks `/healthz` every minute and restarts the proxy hidden and **non-elevated**. |
| Login only via a fresh browser | `scripts/login-cdp.ts` re-uses a Chrome you are already logged in with (CDP on 127.0.0.1:9222). |
| Security | Dependencies updated (0 known vulnerabilities at release), request bodies size-limited, binds to 127.0.0.1 by default, optional `MUSE_PROXY_KEY`. |

## Quick start

Requirements: Node.js 22+, a muse.ai account. Windows 10/11 is tested; Linux and macOS work (the watchdog is Windows-only).

```bash
git clone https://github.com/bayhaqy/muse-api-hermes.git   # or fork it first (recommended)
cd muse-api-hermes
npm install
npx playwright install chromium
cp .env.example .env        # set MUSE_PROXY_KEY to a long random value and MUSE_TZ to your timezone
npm run login               # opens a browser: log in to muse.ai once
npm start                   # http://127.0.0.1:8787
```

Health check: `curl http://127.0.0.1:8787/healthz`. Tests: `npm test`. Types: `npm run typecheck`.

The Muse login expires after some hours. When requests return 401/403, run `npm run login` again; a restart does not renew it.

### Keep it running (Windows)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1
```

## Use it from Hermes Agent

Add a custom provider to Hermes' `config.yaml` and keep the key in an environment variable, never in the file:

```yaml
providers:
  muse:
    api: http://127.0.0.1:8787/v1
    api_key: ${MUSE_API_KEY}        # same value as MUSE_PROXY_KEY in .env
    default_model: muse-spark
```

Pick `muse-spark` (provider `muse`) in the model picker, or send `{"model":"muse-spark","provider":"muse"}` to `/v1/runs`.
Hermes tools (browser, terminal, image generation, file tools) are then callable by Muse through the tool protocol.

### Teaching Muse (what to give muse.ai so it understands)

See **[docs/MUSE-BRIEFING.md](docs/MUSE-BRIEFING.md)**: a ready-to-paste briefing, the protocol the proxy injects on every request, and the facts worth saving in Hermes' memory.

## Files and images

Muse itself returns text. Files come from Hermes tools; the model hands them over with a line `MEDIA:<absolute path>`. Clients such as Bayhaqy Home render images, video, audio, PDF, CSV and markdown inline and offer a download button for docx, xlsx, pptx, zip and json.

## Security notes

- This is an unofficial, reverse-engineered client. It uses **your own** Muse login. Meta's terms and your local law apply; for production use Meta's official Model API.
- Never commit `session.json`, `storage_state.json`, `sessions-store.json` or `.env` (all git-ignored).
- Set `MUSE_PROXY_KEY` and keep `MUSE_PROXY_HOST=127.0.0.1` unless you put your own TLS and auth in front.
- Treat model output as untrusted: tool calls are validated against the declared tool names before they are returned.

## Credits and license

MIT. Original work: Manish (`muse-ai-api`). Hermes additions: Bayhaqy. If you want to reuse this, please **fork the repository** instead of copying files, and keep `LICENSE` and `NOTICE`. Upstream documentation stays in [docs/](docs/) (original README: [docs/upstream-README.md](docs/upstream-README.md)).

## Ringkasan (Indonesia)

Proxy lokal yang membuat **Muse Spark** bisa dipakai sebagai model di Hermes Agent: balasan penuh tanpa terpotong, tool Hermes (browser, terminal, gambar, file) bisa dipanggil lewat protokol `<tool_call>`, watchdog menghidupkan ulang proxy yang mati, dan login lewat Chrome yang sudah ada. Instalasi: `npm install`, `npm run login`, `npm start`, lalu daftarkan sebagai provider `muse` di `config.yaml` Hermes. Sesi login Muse kedaluwarsa tiap beberapa jam: jalankan `npm run login` lagi. Gunakan **fork** jika ingin menyalin proyek ini.
