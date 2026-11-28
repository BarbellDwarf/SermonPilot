# Hydra deployment

Reproducible definition for the SermonPilot console on the `hydra` Docker host.
Files:

| File | Purpose |
|---|---|
| `docker-compose.yml` | The deployment: image, port, seven bind mounts, GPU, log rotation, healthcheck |
| `env.example` | Placeholder environment file; copy to `.env` on the host |
| `README.md` | This runbook |

`.env` is gitignored (root `.gitignore` covers `.env`, `*.env` and `.env.*`).
No secrets or host addresses belong in the committed files.

## Current state (verified 2026-11-28)

| Item | Value |
|---|---|
| Host | `hydra` (`ssh hydra`) |
| Container | `sermonpilot` |
| Image | `sermonpilot:v1.9.4-console-cuda` (image id `4289db8d1bef`, 12.3 GB) |
| Image source | built on hydra from `/root/SermonPilot-build` with `--build-arg GPU_BACKEND=cuda` |
| Started | 2026-11-28T22:15:10Z |
| Port | `0.0.0.0:8504 -> 8504/tcp` |
| GPU | `--gpus all`, RTX 3070 visible to torch |
| Health | `{"ok":true,"version":"1.9.4","db_path_ok":true}` |
| SPA | `200`, `<title>SermonPilot Console</title>`, entry asset `assets/index-uRJZjGvQ.js` |
| Rollback | `sermonpilot:rollback-pre-backlog` (old id `5ef8ceb47d6a`); old `sermonpilot-pre-console` remains stopped |
| Compose | not compose-managed; the live container was created with `docker run` |

The running container has no healthcheck configured and uses the same seven
binds, port, restart policy, 64 MB `/dev/shm` and 1 x 50 MB json-file log limit
as `docker-compose.yml`. The compose file adds the healthcheck.

Startup log check: `Database ready`, `Variant: cuda`,
`torch.cuda.is_available()=True (NVIDIA GeForce RTX 3070)` and all three CUDA
libraries loadable. No errors or tracebacks. One expected `WARNING` reports that
API keys are stored in plaintext in the settings database. An INFO line
(`Variant template layer loaded from ...`) repeats about once per second; it is
noise, not a failure.

## Environment

The live container received its environment at creation time. There is no
`.env` for it on disk, so create `deploy/hydra/.env` before the first compose
run, either from the current container's environment
(`docker inspect sermonpilot` shows it; keep the output off shared logs) or by
re-entering the values in **Settings**. Do not commit the file.

```bash
cd deploy/hydra
cp env.example .env
chmod 600 .env
$EDITOR .env
```

Empty or omitted keys fall back to the settings database. `APP_PASSWORD` must be
set when the port is reachable beyond localhost, which the default
`SERMONPILOT_BIND=0.0.0.0` allows. `MEDIA_SERVER_PUBLIC_HOST` should be the
address media players use to reach hydra.

Note: the live container has no `host.docker.internal` entry, so the
`OLLAMA_HOST` default cannot resolve inside it. The working LLM endpoint is the
one stored in **Settings -> LLM Providers**. Add
`extra_hosts: ["host.docker.internal:host-gateway"]` to the service if the
environment default should become usable.

## Build and transfer

Build on hydra, or build elsewhere and load the image. The image is local
(`sermonpilot:` prefix), not a registry tag.

```bash
# 1. Sync the source to the build context (from the repository root)
rsync -a --delete \
  --exclude .git --exclude .venv --exclude web/node_modules \
  ./ hydra:/root/SermonPilot-build/

# 2. Build on hydra (the web bundle is built inside the image)
ssh hydra 'cd /root/SermonPilot-build && \
  docker build --build-arg GPU_BACKEND=cuda -t sermonpilot:v1.9.4-console-cuda .'
```

Alternative when building on another machine:

```bash
docker build --build-arg GPU_BACKEND=cuda -t sermonpilot:v1.9.4-console-cuda .
docker save sermonpilot:v1.9.4-console-cuda | ssh hydra 'docker load'
```

Keep the tag immutable per release. Tag the previous image before replacing it
if it has no distinct tag, so rollback has a name.

## Validate the compose file

Syntax check without touching the daemon or the live container:

```bash
cd deploy/hydra
docker compose config --quiet
```

Or with a throwaway dummy environment (as run for this change):

```bash
mkdir -p /tmp/hydra-validate && cd /tmp/hydra-validate
cp /path/to/deploy/hydra/docker-compose.yml .
cp /path/to/deploy/hydra/env.example .env
docker compose config
```

Verified locally with Docker Compose v5.2.0: `config` resolves `gpus` to
`count: -1`, `shm_size` to `67108864`, the port to `0.0.0.0:8504`, all seven
binds, `restart: unless-stopped`, and log options `max-file: "1"`,
`max-size: 50m`.

## Redeploy

The live container was not created by compose, so the first compose run needs
the old container removed (after recording the rollback state).

```bash
cd deploy/hydra

# Record what is being replaced
docker inspect sermonpilot --format '{{.Config.Image}} {{.Image}} {{.State.StartedAt}}'

# Replace
docker rm -f sermonpilot
docker compose up -d

# Wait for the healthcheck, then run the smoke checks below
docker compose ps
```

`docker compose up -d` recreates the container when `SERMONPILOT_IMAGE` changes.
Subsequent redeploys only need the new image tagged and `docker compose up -d`.

## Smoke checks

Exact health URL: `http://hydra:8504/api/health` (LAN or reverse proxy:
`http://<hydra-lan-ip>:8504/api/health`).

```bash
# Health: expect {"ok":true,"version":"...","db_path_ok":true}
curl -fsS http://127.0.0.1:8504/api/health

# SPA served: expect 200 and <title>SermonPilot Console</title>
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8504/
curl -fsS http://127.0.0.1:8504/ | grep -o '<title>[^<]*</title>\|assets/index-[A-Za-z0-9_-]*\.js'

# Container and healthcheck state
docker ps --filter name=sermonpilot
docker inspect sermonpilot --format '{{.State.Health.Status}} {{.Config.Image}}'

# Startup log: CUDA, ORT providers, "Database ready", no errors
docker logs --since 5m sermonpilot 2>&1 | head -40
docker logs --since 5m sermonpilot 2>&1 | grep -iE 'error|traceback|exception|critical'
```

Manual checks still required after deploy: sign in at the console with a real
admin account, and run a real (non-dry-run) processing and upload on a short
clip. Neither has been automated or exercised by this deployment work.

## Rollback

The pre-console container is stopped but intact.

```bash
docker rm -f sermonpilot
docker start sermonpilot-pre-console
docker ps --filter name=sermonpilot-pre-console
```

That container has the pre-console image and its original environment and
mounts, so it comes back exactly as it was on 2026-11-28. It does not serve the
console SPA and has no `/api/health`; verify it by its old UI port instead.

If the rollback must be the console image's predecessor under compose instead,
run:

```bash
SERMONPILOT_IMAGE=sermonpilot:v1.9.4-cuda docker compose up -d
```

## Cleanup after the confidence window

Wait long enough to trust the console deployment (suggested: one week of normal
use, including at least one real upload), then remove the old container, its
image name, and the build context:

```bash
ssh hydra

# Old rollback container and image
docker rm sermonpilot-pre-console
docker rmi sermonpilot:rollback-pre-console sermonpilot:v1.9.4-cuda

# Build context and build log (source can be re-synced from the repo)
rm -rf /root/SermonPilot-build
rm -f /root/sermonpilot-build.log /root/sermonpilot-build.pid
```

Older `sermonpilot:*` and `ghcr.io/barbelldwarf/sermonpilot:*` images
(v1.9.0, v1.9.1, v1.9.2 and the dated builds) are also candidates. Remove them
by exact tag, one at a time. Do not run a system-wide `docker image prune` on
hydra; it shares the daemon with unrelated services.
