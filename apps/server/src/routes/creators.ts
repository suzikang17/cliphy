import { Hono } from "hono";
import type { CreatorSource } from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { supabase } from "../lib/supabase.js";
import { inngest } from "../lib/inngest.js";
import { checkRateLimit } from "../lib/rateLimit.js";
import { creatorConfigured, creatorHandle, researchText } from "../services/creator-research.js";
export const creatorRoutes = new Hono<AppEnv>();
creatorRoutes.use("*", authMiddleware);
creatorRoutes.get("/", async (c) => {
  const { data, error } = await supabase
    .from("creator_dossiers")
    .select("*")
    .eq("user_id", c.get("userId"))
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return c.json({ error: "Could not load creator research" }, 500);
  return c.json({ dossiers: data });
});
creatorRoutes.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || !["x", "youtube"].includes(body.platform) || typeof body.handle !== "string")
    return c.json({ error: "Choose X or YouTube and enter a handle." }, 400);
  let handle: string;
  try {
    handle = creatorHandle(body.handle, body.platform);
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400);
  }
  if (!creatorConfigured(body.platform) || !process.env.ANTHROPIC_API_KEY)
    return c.json(
      {
        error:
          "Creator research needs the provider API credentials and Anthropic configured on the server.",
        code: "RESEARCH_NOT_CONFIGURED",
      },
      503,
    );
  const userId = c.get("userId");
  if (!checkRateLimit(`creator-start:${userId}`, 5, 86_400_000))
    return c.json({ error: "Research limit reached. Try again tomorrow." }, 429);
  const { data, error } = await supabase
    .from("creator_dossiers")
    .insert({ user_id: userId, platform: body.platform, handle })
    .select("*")
    .single();
  if (error || !data) return c.json({ error: "Could not create research" }, 500);
  try {
    await inngest.send({
      name: "creator/research.requested",
      data: { dossierId: data.id, userId },
    });
  } catch {
    await supabase
      .from("creator_dossiers")
      .update({ status: "failed", error: "Could not start research. Try again." })
      .eq("id", data.id);
    return c.json({ error: "Could not start research" }, 503);
  }
  return c.json({ dossier: data }, 202);
});
creatorRoutes.get("/:id", async (c) => {
  const { data: dossier } = await supabase
    .from("creator_dossiers")
    .select("*")
    .eq("id", c.req.param("id"))
    .eq("user_id", c.get("userId"))
    .maybeSingle();
  if (!dossier) return c.json({ error: "Research not found" }, 404);
  const offset = Math.max(0, Math.min(10000, Number(c.req.query("offset")) || 0));
  const { data, error } = await supabase
    .from("creator_sources")
    .select("data", { count: "exact" })
    .eq("dossier_id", dossier.id)
    .order("data->popularity", { ascending: false })
    .range(offset, offset + 99);
  if (error) return c.json({ error: "Could not load research sources" }, 500);
  return c.json({
    dossier,
    sources: (data ?? []).map((r) => ({
      ...r.data,
      text: (r.data.text ?? "").slice(0, 2000),
      analysis: undefined,
    })),
    nextOffset: data?.length === 100 ? offset + 100 : null,
  });
});
creatorRoutes.post("/:id/chat", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (typeof body?.question !== "string" || !body.question.trim() || body.question.length > 2000)
    return c.json({ error: "Enter a question up to 2,000 characters." }, 400);
  const { data: dossier } = await supabase
    .from("creator_dossiers")
    .select("*")
    .eq("id", c.req.param("id"))
    .eq("user_id", c.get("userId"))
    .maybeSingle();
  if (!dossier) return c.json({ error: "Research not found" }, 404);
  if (dossier.status !== "completed") return c.json({ error: "Wait for research to finish." }, 409);
  if (!checkRateLimit(`creator-chat:${c.get("userId")}`, 30, 3600_000))
    return c.json({ error: "Too many questions. Try again later." }, 429);
  const terms = body.question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const keyword = terms
    .filter(
      (t: string) =>
        !["what", "their", "about", "does", "have", "this", "that", "with", "they"].includes(t),
    )
    .sort((a: string, b: string) => b.length - a.length)[0];
  let query = supabase.from("creator_sources").select("data").eq("dossier_id", dossier.id);
  if (keyword) query = query.ilike("data->>text", `%${keyword}%`);
  const { data, error } = await query.limit(40);
  if (error) return c.json({ error: "Could not search sources" }, 500);
  const sources = (data ?? []).map((r) => r.data as CreatorSource);
  try {
    const answer = await researchText(
      `Answer the question using the brief and retrieved sources. Be explicit when the evidence does not answer it. Question: ${body.question}`,
      {
        history: Array.isArray(body.history)
          ? body.history
              .slice(-6)
              .filter(
                (turn: { question?: unknown; answer?: unknown }) =>
                  typeof turn?.question === "string" && typeof turn?.answer === "string",
              )
              .map((turn: { question: string; answer: string }) => ({
                question: turn.question.slice(0, 2000),
                answer: turn.answer.slice(0, 8000),
              }))
          : [],
        coverage: dossier.coverage,
        brief: dossier.report,
        sources: sources.map((s) => ({ ...s, text: s.text.slice(0, 5000) })),
      },
    );
    return c.json({ answer, sources: sources.map((s) => ({ url: s.url, title: s.title })) });
  } catch {
    return c.json({ error: "Could not generate an answer. Try again." }, 502);
  }
});
