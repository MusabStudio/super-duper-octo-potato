# Project Zero — AI authoring CLI (`npm run pz`)

`tools/pz.mjs` is a prompt-to-episode CLI on top of the Project Zero 4.0 story compiler. You describe a
story in plain language; a chat model you configure (a **local** server such as Ollama / LM Studio /
llama.cpp, or **any custom OpenAI-compatible API endpoint** with your own base URL, API key and model id)
writes a Project Zero Markdown script; the CLI checks it with the *real* interpreter/validator/planner,
asks the model to repair any lines it could not understand, writes `episodes/<slug>/story.md` +
`story.json` (+ `generation.json`) and then runs the normal engine pipeline:

```
prompt -> chat model -> story.md -> story:compile (interpreter -> planner -> Kokoro TTS -> audio mix -> timeline)
       -> optional contact sheet (stills) -> optional 1080x1920 MP4 (render)
```

Only the **story text** comes from the model. Rendering, TTS, music, SFX, cameras and animation stay 100%
local (Kokoro, Three.js/Chromium, ffmpeg). Nothing in the engine or renderer calls an AI service.

## Quick start

```powershell
# 1) interactive studio (menu: create / providers & settings / compile-render existing episodes)
npm run pz

# 2) or add a provider directly. LOCAL, OpenAI-compatible (Ollama):
npm run pz -- provider add --type local --preset ollama --id ollama --model qwen2.5:7b --default
#    LOCAL, LM Studio:    --preset lmstudio --base-url http://127.0.0.1:1234/v1 --model <loaded-model-id>
#    LOCAL, llama.cpp:    --preset llamacpp --base-url http://127.0.0.1:8080/v1  --model <model-id>
#    CUSTOM API (OpenAI-compatible: base URL + API key + model id):
npm run pz -- provider add --type custom --id my-api --base-url https://api.example.com/v1 `
             --model <model-id> --api-key <key> --default
#    (or keep the key out of the file: --api-key-env MY_API_KEY)

#    OpenCode Go (custom endpoint, Go key; session + User-Agent headers are sent automatically):
npm run pz -- provider add --type custom --preset opencode-go --id opencode-go `
             --model deepseek-v4.1-flash --api-key <oc_sk_...> --default

# 3) check the provider (tiny request, reports latency or a friendly error)
npm run pz -- provider test
npm run pz -- provider models            # list model ids offered by the endpoint

# 4) create an episode from a prompt (compiles by default; add --stills / --render)
npm run pz -- create --prompt "A lighthouse keeper hears a knock from below the sea." `
             --scenes 2 --seconds 50 --style "eerie suspense" --music tense --stills
#    or simply:
npm run pz -- "A lighthouse keeper hears a knock from below the sea."
#    or with a brief file:
npm run pz -- create --prompt-file brief.txt --episode my-lighthouse --stills --render
```

After generation the CLI prints the cast, the sets, the estimated length and any diagnostics. When there
are no problems it compiles straight away, shows a contact sheet with `--stills` and renders the MP4 with
`--render` (`episodes/<slug>/out/<slug>.mp4`).

## Interactive studio

`npm run pz` (with no arguments, in a terminal) opens a menu:

1. **Create a story from a prompt** — asks the idea, number of scenes, target seconds, tone, optional
   title, music style, episode folder name, then whether to generate + compile, render a contact sheet,
   render the MP4. If no provider is configured it offers the provider wizard first.
2. **Providers & settings** — list providers (keys masked), add a provider (wizard: local preset or
   custom API), set the default, test a provider, list the models an endpoint offers and pick one,
   remove a provider, edit defaults (music, scenes, seconds, stills, render, attempts).
3. **Compile / stills / render an existing episode** — lists `episodes/*` that contain a `story.md`
   and runs compile, stills, render, report or preview for the chosen episode.
4. **Help** — the command reference.
5. **Quit**.

## Provider settings (`config/providers.json`)

Settings live in `config/providers.json` inside the project (git-ignored). Override the location with
`--config <file>` or the `PZ_CONFIG` environment variable. `config/providers.example.json` documents the
format. Each provider entry:

| Field | Meaning |
|---|---|
| `type` | `local` (a server on your machine) or `custom` (any hosted/self-hosted OpenAI-compatible API) |
| `flavor` | `openai` (default; POST `<baseUrl>/chat/completions`), `ollama` (native POST `<base>/api/chat`), or `auto` |
| `label` | free text shown in the CLI |
| `baseUrl` | the endpoint base, e.g. `http://127.0.0.1:11434/v1` or `https://api.example.com/v1` |
| `model` | the model id sent to the endpoint (see `pz provider models`) |
| `apiKey` | optional key, stored locally in plain text (never printed — always masked) |
| `apiKeyEnv` | name of an environment variable holding the key; **wins over `apiKey`** when set |
| `headers` | optional extra HTTP headers as an object, e.g. `{ "x-opencode-session": "..." }` (see below) |
| `temperature` | 0..2 (default 0.8) |
| `maxTokens` | reply token budget (default 2600; raise for long 3-scene scripts) |
| `timeoutMs` | request timeout (default 180000) |

Endpoint rules:

- OpenAI-compatible (`flavor: openai`, or `auto` with a URL containing `/v1`): `POST <baseUrl>/chat/completions`
  with `Authorization: Bearer <key>` only when a key exists. `baseUrl` values such as
  `https://host/v1`, `https://host/openai/v1`, `https://host` (→ `/v1/chat/completions`) and a full
  `.../chat/completions` URL all work.
- Native Ollama (`flavor: ollama`, or `auto` for `http://127.0.0.1:11434` without `/v1`): `POST <base>/api/chat`.
- `pz provider models` uses `GET <base>/v1/models` and falls back to Ollama's `GET /api/tags`.

Local presets (`--preset`): `ollama` (`http://127.0.0.1:11434/v1`), `lmstudio`
(`http://127.0.0.1:1234/v1`), `llamacpp` (`http://127.0.0.1:8080/v1`), `opencode-go`
(`https://opencode.ai/inference/go/v1`), `custom`.

### OpenCode Go and custom request headers

Every request carries `User-Agent: project-zero-ai/0.2.0` (gateways such as OpenCode Go ask clients to
identify themselves instead of using a generic SDK name). For **OpenCode Go** endpoints
(`https://opencode.ai/inference/go/v1`, chosen by the `opencode-go` preset or detected automatically from
the base URL) the CLI also sends a stable `x-opencode-session` header: one id per generated story
(`pz-story-<uuid>`, the same for the draft and all repair passes so routing / prompt caching works), and a
fresh id for each `provider test` / `provider models` call. That is why the Go endpoint no longer answers
`HTTP 400 ... missing x-opencode-session`.

Other OpenAI-compatible gateways that need extra headers can set them per provider:

```powershell
npm run pz -- provider add --type custom --id gw --base-url https://gw.example.com/v1 --model m --api-key k `
             --header "X-Team: blue" --header "X-Trace: 42"
npm run pz -- provider set gw --header "X-Extra: yes"        # merged with the existing headers
npm run pz -- provider set gw --headers '{"X-Json":"1"}'     # or a JSON object
```

- `headers` are merged after the defaults; `Authorization`, `Content-Type`, `Content-Length`, `Host`,
  `Connection`, `Accept-Encoding` and `Transfer-Encoding` are always managed by the CLI and cannot be
  overridden. A header that already exists is never asked again if you leave it out; an existing
  `x-opencode-session` is still replaced by the per-conversation id on OpenCode Go.
- Header values are shown as-is in listings unless their name looks sensitive (`key`, `token`, `secret`,
  `auth`, `cookie`, `session`), in which case they are masked like API keys.
- In the wizard, choosing **Custom API** offers `1) OpenCode Go` (pre-filled URL, label `OpenCode Go`,
  provider id `opencode-go`, automatic session header) or `2) Other OpenAI-compatible API`, and lets you
  type optional extra headers (`Name: Value; Name2: Value2`).
Quick local setup examples: `ollama serve` + `ollama pull qwen2.5:7b`; LM Studio → Developer → Start
Server; `llama-server -m model.gguf --port 8080`.

Defaults (`pz settings`): `music` (soft / tense / uplift / drone / none), `scenes`, `seconds`, `stills`,
`render`, `attempts` (repair passes, default 2), `episodesDir`.

```powershell
npm run pz -- settings                       # show config path, provider, defaults
npm run pz -- settings set music soft        # change a default
npm run pz -- provider set my-api --model other-model --temperature 0.6
npm run pz -- provider default ollama
npm run pz -- provider show my-api           # JSON without the key (apiKeySet: true)
npm run pz -- provider remove old-provider
```

One-off overrides that are **not saved**: `--provider <id>`, `--model <id>`, `--base-url <url>`,
`--api-key <key>` (ad-hoc provider when `--base-url` is given), `--temperature`, `--max-tokens`.

## Create options

| Flag | Meaning |
|---|---|
| `--prompt "..."` (or positional text / `--prompt-file brief.txt`) | the story brief |
| `--episode <slug>` | episode folder (default: slug of the generated title; never overwrites without `--force`, otherwise picks `<slug>-2`, ...) |
| `--scenes N` / `--seconds N` | structure requested from the model (default from settings: 2 scenes, 50 s) |
| `--style "..."` | tone/genre hint (e.g. `"emotional drama"`, `"suspense"`) |
| `--title "..."`, `--tag "..."` | force the title / the small pill at the top of the video |
| `--music soft|tense|uplift|drone|none` | music bed (`music.gain` is set per style) |
| `--tail N`, `--end-hold N` | seconds after the content; extra hold of the final frame before fade/end card (e.g. `--end-hold 2.2` to end on a close-up) |
| `--cast "..."`, `--setting-hints "..."`, `--ending "..."`, `--avoid "..."` | extra instructions appended to the brief |
| `--attempts N` / `--no-repair` | max repair passes (default 2) / disable repairs |
| `--temperature`, `--max-tokens` | one-off sampling overrides |
| `--compile` (default) / `--no-compile` | run `story:compile` after writing the files |
| `--stills` | also render the contact sheet (`out/stills/sheet.png`) |
| `--render` | also render the full MP4 (production profile, 1080x1920 @ 24 fps) |
| `--out-dir <dir>` | episodes root for this run (default `episodes/`, env `PZ_EPISODES_DIR`) |
| `--force` | overwrite an existing `story.md` in the chosen episode folder |
| `--yes` | never prompt (also makes `provider add` non-interactive) |
| `--quiet` | less logging during generation |

Provider commands also accept `--header "Name: Value"` (repeatable) and `--headers '{"Name":"Value"}'` for
extra HTTP headers (also valid together with an ad-hoc `--base-url` on `create` / `provider test`).

## How the generation loop works (and why drafts get repaired)

1. **System prompt** (`engine/director/authoring/prompt.js`): generated from the live registries — the
   eight sets with their keywords/anchors/features, the eleven character presets with default voices, the
   Kokoro voice list, the supported beat grammar (staging, movement, body language, reactions, sounds,
   camera, dialogue, narrator voice-over), explicit warnings about unsupported actions, pacing values, an
   originality/safety rule and a worked example that itself passes the compiler with zero diagnostics.
2. **User prompt**: the brief + scene count, target seconds, tone, title, optional cast/setting hints and
   ending requirement.
3. **Model call** (`chatCompletion` in `engine/director/authoring/providers.js`): one non-streaming
   chat-completions request, with timeout, friendly error messages (connection refused / timeout /
   auth / 404 / 429 / 5xx / HTML instead of JSON) and the API key never printed.
4. **Extraction + preflight** (`engine/director/authoring/draft.js`): strips preamble/fences, then runs
   the draft through the *real* chain — `interpretStory -> validateStoryIR -> resolveCast ->
   resolveEnvironment -> planStory` — with estimated voice durations, and collects every non-info
   diagnostic together with the exact offending sentence (unknown sentences, unsupported actions
   dropped by the planner, missing presets, etc.).
5. **Repair passes**: if anything was flagged and passes remain, the CLI sends one self-contained user
   turn with the previous draft, the numbered problems and the rules; the model returns the full
   corrected script, which is preflighted again. The loop stops at zero problems or when passes run out.
6. **Files**: `story.md`, `story.json` (title, tag, fps, music, options) and `generation.json` (provider
   id/label/type/baseUrl/model, per-pass timings/token usage/problem counts, final stats and remaining
   problems; **no API keys**).
7. **Engine**: `tools/story.mjs compile` (WYSIWYG: the same compiler as hand-written episodes) and
   optionally stills / render.

## Files

| File | Role |
|---|---|
| `tools/pz.mjs` | CLI: menu, create, provider, settings (the only module that touches files / spawns the engine) |
| `engine/director/authoring/providers.js` | pure provider settings model: presets, normalisation, masking, request building (OpenAI-compatible + native Ollama), response extraction, `chatCompletion`, `listModels`, `ProviderError` |
| `engine/director/authoring/prompt.js` | system prompt built from the registries, user prompt, repair prompt, test message |
| `engine/director/authoring/draft.js` | Markdown extraction, title/slug, `preflightStory` (real compiler chain, offline), problem formatting |
| `config/providers.example.json` | settings template (copy to `config/providers.json` or use the wizard) |
| `tests/authoring-cli.test.mjs` | 20 tests: config/masking/secret hygiene, request building for both flavours, response extraction, prompt content + example validity, preflight problem reporting, mock-server HTTP (success, 401/404/400, empty, non-JSON, connection refused, timeout, model listing + Ollama fallback), OpenCode Go headers (`x-opencode-session` per conversation, project-zero User-Agent), custom `--header` merging/reserved names, CLI provider/settings commands, create with repair loop, `--no-repair`, overwrite protection, missing provider guidance, secret-leak checks, and a full `create --compile` run through the real engine pipeline |

## Privacy / safety notes

- Settings (including API keys if you store them) are kept in `config/providers.json`, which is
  git-ignored. Prefer `--api-key-env MY_VAR` so the key stays in the environment. The CLI never prints
  the key: listings show `sk****56 (n chars)` and `--json` / `generation.json` only expose `apiKeySet`.
- When you use a custom (cloud) API, the story brief and the format instructions are sent to that
  endpoint. Local providers (Ollama / LM Studio / llama.cpp) keep everything on this PC.
- The system prompt instructs the model to write only original, PG content; the user is responsible for
  the brief and for reviewing the generated draft before publishing.

## Limitations (honest)

- The authoring loop needs a model that follows instructions reasonably well. Small local models may
  produce drafts with unknown sentences; the repair pass helps, but remaining diagnostics are printed
  and kept in `generation.json` (the episode still compiles — flagged beats are dropped/reported like in
  hand-written stories). Nothing is silently "fixed up" by inventing a new beat.
- Labels are display names, never secrets: if a string that looks like an API key (e.g. `oc_sk_...`,
  `sk-...`, a 32+ char token) is typed into the Label prompt or restored from an older config, it is
  replaced by the default label (`OpenCode Go`, `Custom API`, ...) and never printed or saved as a label.
  If you ever paste a key into the wrong prompt, rotate it at the provider.
- Other OpenAI-compatible gateways that need extra headers: add them with `--header "Name: Value"` (see
  "OpenCode Go and custom request headers").
- Only plain chat-completions endpoints are supported (no streaming, no tool/function calling, no image
  generation, no provider-specific SDKs). Reasoning models (e.g. DeepSeek V4.1 Flash on OpenCode Go) spend
  tokens thinking before the answer: keep `maxTokens` generous (`--max-tokens 4000` or more) — reasoning
  tokens are reported in `generation.json` (`usage.completion_tokens_details.reasoning_tokens`) and are
  billed by the provider. The CLI strips any preamble before the `# Title` heading, so a model that
  "thinks out loud" first still yields a clean `story.md`.
- The model never edits the engine or the renderer; it only writes the script text.
- `create --render` renders synchronously in the terminal (minutes); use the menu's episode actions or
  `npm run story:render -- <ep>` afterwards if you prefer to render separately.
- `--episode` names are sanitised to `[a-z0-9._-]`; generated episodes default to `episodes/<title-slug>`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Connection refused ... make sure the server is running` | start Ollama (`ollama serve`), LM Studio's local server (port 1234) or `llama-server` (port 8080), or check the base URL |
| `Authentication failed (HTTP 401/403)` | `npm run pz -- provider set <id> --api-key <key>` or `--api-key-env MY_VAR` |
| `Not found (HTTP 404)` | base URL usually ends with `/v1`; check the model id with `npm run pz -- provider models` |
| `HTTP 400 ... missing x-opencode-session` | use an OpenCode Go URL (`https://opencode.ai/inference/go/v1`) or the `opencode-go` preset — the session header is then sent automatically; if you proxy the endpoint, pass it through or set `--header "x-opencode-session: <id>"` |
| `has no model id` | `npm run pz -- provider set <id> --model <model-id>` |
| `did not return JSON` | the URL is not an OpenAI-compatible endpoint — fix the base URL or use `--flavor ollama` |
| `timed out` | local model still loading or too slow: raise `--timeout-ms` (provider setting) or use a smaller model |
| `returned no text` | raise `--max-tokens` (reasoning models spend tokens thinking) |

## Environment variables

| Variable | Effect |
|---|---|
| `PZ_CONFIG` | settings file path (default `config/providers.json`; same as `--config`) |
| `PZ_EPISODES_DIR` | episodes root for `pz` (default `episodes/`; same as `--out-dir` on `create`) |
| `<apiKeyEnv>` | any variable named in a provider's `apiKeyEnv` field supplies that provider's key |
| `NO_COLOR` | disable ANSI colours |
