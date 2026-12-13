import { Hono } from "hono";
import { readFileSync } from "node:fs";
import { adminAuthMiddleware } from "./middleware.js";
import { loginRoutes } from "./login.js";
import { adminUserRoutes } from "./users.js";
import { adminSummaryRoutes } from "./summaries.js";
import { adminQueueRoutes } from "./queue.js";
import { adminProxyTestRoutes } from "./proxy-test.js";

export const adminRoutes = new Hono();

// HTMX is served from here (self-hosted to avoid CSP issues). The Worker entry
// imports it as text and hands it over with setHtmxSource(); local Node dev
// reads it from node_modules.
let htmxJs: string | null = null;
export function setHtmxSource(text: string): void {
  htmxJs = text;
}
function getHtmxJs(): string {
  htmxJs ??= readFileSync("node_modules/htmx.org/dist/htmx.min.js", "utf-8");
  return htmxJs;
}

adminRoutes.get("/htmx.js", (c) => {
  c.header("Content-Type", "application/javascript");
  c.header("Cache-Control", "public, max-age=86400");
  return c.body(getHtmxJs());
});

// Auth middleware applies to all admin routes (skips login internally)
adminRoutes.use("*", adminAuthMiddleware);

// Mount sub-routes
adminRoutes.route("/login", loginRoutes);
adminRoutes.route("/users", adminUserRoutes);
adminRoutes.route("/summaries", adminSummaryRoutes);
adminRoutes.route("/queue", adminQueueRoutes);
adminRoutes.route("/proxy-test", adminProxyTestRoutes);

// Dashboard redirect
adminRoutes.get("/", (c) => c.redirect("/api/admin/users"));
