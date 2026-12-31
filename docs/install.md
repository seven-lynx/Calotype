# install

What has to be on the machine before `calotype run` can render. Neither piece is bundled, linked
or managed by this tool: the engine is a service on loopback, and the weights are files you put
where the engine looks. That boundary is a non-goal of this tool, not an unfinished feature.

`calotype doctor --live` is the check. Before this page is carried out it prints
`FAIL engine  engine unreachable at http://127.0.0.1:8188/system_stats` and exits 2, which is the
gate working. After it, the same command exits 0.

## 1. ComfyUI, the engine

1. Download the **ComfyUI Portable, NVIDIA (CUDA 13.0, Python 3.13)** archive from
   https://docs.comfy.org/installation/comfyui_portable_windows. The other package is CUDA 12.6
   with Python 3.12, for 10-series and older cards; an RTX 3060 Ti takes the first.
2. Extract with 7-Zip to a path with no spaces and room to grow, for example
   `E:\AI\ComfyUI_windows_portable`.
3. Run `run_nvidia_gpu.bat` once, by hand, and wait for
   `To see the GUI go to: http://127.0.0.1:8188`. Then close the browser tab; the window stays.
4. Check that the build carries the FLUX.2 nodes, because the archive the release page calls latest
   does not: it unpacks ComfyUI 0.3.50 and stops at `qwen_image`, with no `Flux2Scheduler` and no
   `EmptyFlux2LatentImage`. Three commands, all from the extraction root, move it to master, which is
   0.47.0:

   ```powershell
   git -C ComfyUI fetch origin master
   git -C ComfyUI checkout -B master origin/master
   python_embeded\python.exe -m pip install -r ComfyUI\requirements.txt
   ```

   `docs/compat.md` records the version this was measured on and what it answers. An unknown node
   comes back from `/object_info` as an empty 200 rather than an error, so "the graph was accepted"
   is not the check - the version is.
5. Record the extracted path as `engine.home` in `calotype.json`. That is what makes the weights
   check in `doctor` able to fail on a machine with no weights, instead of skipping.
6. Record the version `doctor` prints in `docs/compat.md`. ComfyUI has no semver for its API.

ComfyUI is GPL-3.0. This repository never vendors it, never bundles it, and never copies a node
from it: everything is HTTP to 127.0.0.1:8188. See `THIRD_PARTY_NOTICES.md`.

```powershell
node src/cli.js doctor --live   # ok   engine  0.x.y at http://127.0.0.1:8188
```

## 2. The optional duck-ai-api engine

ComfyUI is the default engine. A project can instead render through a local **duck-ai-api**
server, an OpenAI-compatible loopback service with a `POST /v1/images/generations` route. The
server is started by hand, like ComfyUI - this tool never starts it - and its default port is 4141:

```powershell
npx duck-ai-api@latest        # 127.0.0.1:4141; GET /health answers the version
```

Select it in `calotype.json` with `engine.provider: "duck"` - the ComfyUI keys stay where they
are, so removing the provider returns the project to ComfyUI:

```json
{
  "engine": { "provider": "duck" },
  "duck": { "url": "http://127.0.0.1:4141", "model": "gpt-4o-mini" }
}
```

`"engine": "duck"` is accepted as shorthand for `{"provider": "duck"}`. `duck.url` defaults to
`http://127.0.0.1:4141` and `duck.model` to `gpt-4o-mini`; an empty value or a provider other
than `comfyui` or `duck` is a plan error (exit 3).

The duck engine needs no ComfyUI and no weight files under `engine.home`: `doctor`'s `weights`
line is a `skip`, and `doctor --live` probes `GET /health` at `duck.url` and prints the
duck-ai-api version on the `engine` line. `run` and `resume` fill the same profile graph as for
ComfyUI and post its prompt and size to `/v1/images/generations`, accepting a `b64_json` field or
a `url` to fetch once. The answer must be a PNG or JPEG. A JPEG is decoded once in process and
written as `runs/<stamp>/images/<step-stem>.png`, with `derived: { source: "jpeg", output: "png" }`
in the sidecar: the PNG frame is lossless about pixels a JPEG already made lossy, so it is neither
vector art nor a lossless capture. A JPEG this build cannot decode (progressive, arithmetic-coded,
CMYK or twelve-bit) is written unchanged as `<step-stem>.jpg` with the reason in `derived`. A profile size outside duck's
set (`256x256`, `512x512`, `1024x1024`, `1792x1024`, `1024x1792`) is sent as `auto`.

## 3. Weights

ComfyUI loads from its own tree, so the files go under `engine.home`:

```
models/diffusion_models/   the transformer: flux2-klein-4b fp8, z-image int8, sdxl
models/text_encoders/      the text encoder the graph names (Qwen3-4B for klein)
models/vae/                the matching VAE
```

- Take the fp8 or int8 build of the transformer and the VAE, not bf16: on an 8 GiB card a bf16
  transformer streams from system RAM and the run takes minutes instead of seconds. The text encoder
  is the exception, and not a choice - the klein repo publishes no fp8 encoder, and the one quantized
  build it has is fp4, which is Blackwell. `qwen_3_4b.safetensors` is bf16 at 7.49 GiB, and loading it
  is what the first image of a batch pays for.
- The exact file names live on the model page (BFL for the base weights, Comfy-Org for the fp8 and
  int8 builds and the matching encoder and VAE). **Record what you downloaded in the profile** -
  `model`, `textEncoder`, `vae`, and the same relative paths in `files` - so that `doctor` can check
  it and the run manifest can hash it.
- Adding `extra_model_paths.yaml` lets a 4 GB checkpoint live on another drive without moving
  ComfyUI. The run manifest still records the path and the hash.
- Weights never enter git: `.gitignore` already drops `*.safetensors`, `*.gguf`, `*.ckpt`.

Turn the card's tail off while rendering. ComfyUI streams from system RAM once VRAM is full, and
that is a ten-times slowdown rather than an error; in the NVIDIA Control Panel set
**Prefer No Sysmem Fallback** for `python.exe` so an over-budget profile fails instead of crawling.

## 4. Ollama, the sidecar

Optional. Two jobs: expand a terse prompt into a full one, and review a finished batch with a
vision model. It cannot render - see `research.md` section 1.

```powershell
winget install --id Ollama.Ollama --accept-source-agreements --accept-package-agreements
curl.exe http://127.0.0.1:11434/api/version     # the desktop app is the server
ollama pull qwen3-vl:8b                          # vision, for critic
ollama pull qwen3:8b                             # text, for expand
```

Hold a model loaded only while a batch runs, and eject it when the batch ends:

```powershell
# warm: default keep_alive is 5m, so this is what stops a reload between images
curl.exe -X POST http://127.0.0.1:11434/api/generate -d '{\"model\":\"qwen3:8b\",\"keep_alive\":\"30m\"}'
curl.exe http://127.0.0.1:11434/api/ps                                              # what is resident
curl.exe -X POST http://127.0.0.1:11434/api/generate -d '{\"model\":\"qwen3:8b\",\"keep_alive\":0}'   # eject
```

Measured here on 2026-12-02: Ollama 0.40.19 was already running on 11434 while `ollama` was not on
`PATH`, so `doctor` is the reliable probe, not `Get-Command`.

## 5. Eject, and what proof looks like

ComfyUI has no unload endpoint that answers with a number. `POST /free` sets a flag the worker
picks up, so the tool re-reads `/system_stats` after the call - every 250 ms for up to 2 s by
default (`--wait MS`), until free VRAM rises and holds or the window expires - and prints the
settled GiB that came back and the elapsed wait:

```powershell
# what the eject verb will do, by hand
curl.exe -X POST http://127.0.0.1:8188/free -H "content-type: application/json" -d '{\"unload_models\":true,\"free_memory\":true}'
curl.exe http://127.0.0.1:8188/system_stats
```

If `vram_free` still does not rise after the wait, the flag was accepted and nothing was unloaded,
and the honest report is `eject   0.0 GiB reclaimed - the engine took the request and unloaded
nothing after 2.0s` rather than a success line.

## 6. What is still manual

ComfyUI has no `--eject` and no supervised start, and calotype starts no daemon of its own: it opens
HTTP connections and nothing else, so there is no process for a later verb to stop and `eject` is the
only one that reaches the engine's memory. A ComfyUI launched by double clicking
`run_nvidia_gpu.bat` stays running after a batch, and closing that window is the operator's job -
killing a process this tool did not start is how a batch loses someone else's work.

## 7. Backup and restore

The project is plain files - there is no database to dump. Back up these paths from the project
root:

- `calotype.json` - engine URLs, `engine.home` and the optional Ollama URL
- `profiles/` - the profiles the runs hash
- `templates/` - the prompt families
- `vars/` - the grids
- `graphs/` - the node graphs a profile references
- `runs/` - each edition's manifest, event log, sidecars and images

One PowerShell copy writes the whole project to a backup drive:

```powershell
New-Item -ItemType Directory -Force D:\backup\calotype | Out-Null
Copy-Item -Recurse calotype.json, profiles, templates, vars, graphs, runs D:\backup\calotype
```

Restore by copying the same paths back into the project root. `runs/<stamp>/events.jsonl` is the
append-only log the fold reads - keep it beside the images and sidecars for that run, and never edit
it by hand. `runs/` can be large, so keep only the editions you care about if space is short.
`calotype.json` records `engine.home`, so on another machine edit that path before running
`calotype doctor`. `calotype init --force` rewrites the config, profile, template and grid, so back
them up before you use it.

## 8. Install from a release asset

A release cut from a tree that carries `.github/workflows/release.yml` attaches four files:
`calotype-vX.Y.Z.zip` (the source tree this repository builds a release from - no weights and no
local state), `SHA256SUMS.txt`, `THIRD_PARTY_NOTICES.md` and `LICENSE`. The v0.1.0 release predates
that workflow and its page carries the release notes only, so install v0.1.0 from its tag or a
checkout. Download all four assets from a workflow-built release into one directory and verify the
archive before using it:

```powershell
Get-FileHash calotype-vX.Y.Z.zip -Algorithm SHA256   # compare with the line in SHA256SUMS.txt
sha256sum -c SHA256SUMS.txt                          # Linux and macOS
Expand-Archive calotype-vX.Y.Z.zip -DestinationPath calotype-vX.Y.Z
cd calotype-vX.Y.Z
npm install --global .
calotype --version                                   # prints X.Y.Z
```

`node scripts/release-assets.mjs --check --out dist` is the same check the tag workflow runs before
attaching the files.

The archive is unsigned, so `SHA256SUMS.txt` is the integrity check. To remove the CLI, run
`npm uninstall --global calotype`; `node scripts/install-check.mjs` from a checkout is the offline
proof of install -> first run -> uninstall: it stages the shipped tree, archives it with the release
builder, unpacks the archive and packs that copy - the tree you have after `Expand-Archive` - installs
the tarball into a throwaway prefix without dev dependencies, runs `--version`, `init`, `doctor` and
`plan` in an empty project, then uninstalls and checks the bin and package directory are gone.

