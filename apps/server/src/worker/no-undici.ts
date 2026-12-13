// Stands in for `undici` in the Worker bundle (wrangler alias). On Cloudflare
// the proxy goes through the devbox relay (PROXY_RELAY_URL), never ProxyAgent.
throw new Error("undici is not available on Cloudflare Workers; set PROXY_RELAY_URL");
