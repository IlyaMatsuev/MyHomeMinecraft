# CLAUDE.md

Minecraft **Java Edition** server (vanilla gameplay on Fabric, for the server-side [EasyAuth](https://modrinth.com/mod/easyauth) mod) for a home LAN, run with Docker Compose on a **Linux** host (no macOS/Windows support needed) using the
[`itzg/minecraft-server`](https://docker-minecraft-server.readthedocs.io/) image. This repo holds config only: no app code.

## Layout

- `docker-compose.yaml`: container wiring only (port, volume, `EULA`, health check timing for `--wait`). Loads all settings via `env_file: .env`.
- `.env.example` → copy to `.env` (gitignored, claudeignored): every server setting, passed to the container as-is, so names must be [image env vars](https://docker-minecraft-server.readthedocs.io/en/latest/variables/). `server.properties` is generated from them. Compose refuses to start without `.env`.
- `data/`: world, logs, generated `server.properties`, `whitelist.json`. Gitignored. **This is the save game. Never delete it.**
- `myhome.yaml`: manifest for installing with [MyHomeInfra](https://github.com/IlyaMatsuev/MyHomeInfra) (state to migrate, settings shown in its menu, `npm start` / `docker compose down`). It runs the
  scripts without a terminal, asks for the empty `required` settings itself (keep them empty in `.env.example`) and shows the comments from `.env.example`. Keep both files in sync.
- `package.json`: npm scripts wrapping Docker Compose (`setup` runs before `start`/`restart`, `status` after), plus Prettier + Husky. No build.

## Network

- Minecraft is raw TCP (`SERVER_PORT` in `.env`, default `25565`), not HTTP, and has no TLS. Traefik can't route it by hostname (`HostSNI` needs TLS), so
  the port is published straight from the container instead of going through the existing Traefik proxy.
- Players connect to `mc.<domain>.duckdns.org` (or the host's LAN IP). That name needs to resolve to the Docker host's LAN
  IP, the same way the other LAN-only `*.duckdns.org` services do. With the default port, clients don't need to type it.
- Reachable from the internet via a router port forward of `SERVER_PORT`, so EasyAuth passwords are mandatory (see Rules). Never
  publish RCON (`25575`).

## Commands

```bash
npm run setup                             # scripts/setup.js: create .env if missing, ask for empty SERVER_ADDRESS / OPS / ENABLE_WHITELIST / WHITELIST, save to .env.
                                          # Without a terminal it fails on empty values, except WHITELIST, which gets OPS
npm test                                  # tests of scripts/setup.js (node:test, no dependencies)
npm start                                 # setup + start / apply config changes, waits until healthy (compose --wait), then status
npm restart                               # same, but force-recreates the container
npm run status                            # scripts/status.js: container state, Docker health (mc-health ping), SERVER_ADDRESS:SERVER_PORT
docker compose logs -f minecraft          # logs
docker exec -i minecraft rcon-cli         # server console (e.g. `whitelist add Name`, `op Name`, `save-all`)
docker compose down                       # stop (world is saved on shutdown)
npm run prettier -- <file>                # format
```

## Rules

- The game version is pinned via `VERSION` in `.env` (the image falls back to the newest release if it is missing). Never use `LATEST`, and only bump it manually after
  both players' launchers have the new version. World upgrades are one-way, so back up `data/` first and never downgrade.
  To find the latest release:
  `curl -s https://piston-meta.mojang.com/mc/game/version_manifest_v2.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["latest"]["release"])'`
- `ONLINE_MODE=FALSE` by default (players use TLauncher). Offline mode allows unofficial launchers, but usernames are then unverified and
  `OPS`/`WHITELIST` entries need a `:offline` suffix (`scripts/setup.js` adds the missing ones), otherwise the image resolves them to
  the official account's UUID and they won't match. Switching modes later changes every player's UUID (inventories/progress don't carry over).
- Offline mode can't verify names, so EasyAuth (`MODRINTH_PROJECTS=fabric-api,easyauth`) makes players `/register` a password and
  `/login` on every join. Only server-side mods: players must be able to join with a plain vanilla client. The image doesn't fetch mod
  dependencies by default, so list them explicitly (EasyAuth needs `fabric-api`, Universal Graves needs `polymer`). Its config lives in `data/config/EasyAuth/`.
- Keep the whitelist enforced.
- Prettier settings: YAML/JSON use 2 spaces and double quotes; everything else uses 4 spaces and single quotes, 140 columns.
