# Cliphy proxy relay

Cloudflare Workers cannot send a request through an HTTP proxy, and YouTube
blocks datacenter addresses. So the Worker sends proxied requests here, and
this forwards them through the residential proxy (Decodo) — ADR 0074. It is
one file with no dependencies (`relay.mjs`; Node 22's fetch reads
`HTTPS_PROXY` when `NODE_USE_ENV_PROXY=1`).

## Run it (devbox2)

```sh
mkdir -p ~/.config/cliphy-proxy-relay
(umask 077; cat > ~/.config/cliphy-proxy-relay/env <<EOT
RELAY_SECRET=$(openssl rand -hex 24)
HTTPS_PROXY=<the Decodo URL, the same value as PROXY_URL>
HTTP_PROXY=<same>
EOT
)
cp services/proxy-relay/cliphy-proxy-relay.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now cliphy-proxy-relay
curl http://127.0.0.1:9020/health
```

It listens on 127.0.0.1:9020 only. Its public HTTPS address is Tailscale
Funnel: `tailscale funnel --bg 9020` (once: `sudo tailscale set --operator=$USER`).

## Tell the Worker

```sh
cd apps/server
npx wrangler secret put PROXY_RELAY_URL     # https://devbox2.<tailnet>.ts.net
npx wrangler secret put PROXY_RELAY_SECRET  # RELAY_SECRET from the env file
```

## Protocol

Any method to `/` with `x-relay-target: <url>` and `x-relay-secret`. The
answer is the target's status, headers and (decoded) body, plus
`x-relay-final-url` after redirects. A network failure is a 502 with
`x-relay-error`. `GET /health` needs no secret.
