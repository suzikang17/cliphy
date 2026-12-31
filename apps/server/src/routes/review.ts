import { Hono } from "hono";
import { reviewQueue, type ClipReview } from "@cliphy/shared";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { toClip } from "../lib/mappers.js";
export const reviewRoutes = new Hono<AppEnv>();
reviewRoutes.use("*", authMiddleware);
reviewRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const [{ data: clips, error }, { data: reviews, error: reviewError }] = await Promise.all([
    libraryClips()
      .eq("user_id", userId)
      .is("deleted_at", null)
      .eq("status", "completed")
      .order("saved_at", { ascending: false })
      .limit(1000),
    supabase.from("clip_reviews").select("*").eq("user_id", userId).limit(1000),
  ]);
  if (error || reviewError) return c.json({ error: "Could not load your review queue" }, 500);
  return c.json({
    items: reviewQueue((clips ?? []).map(toClip), (reviews ?? []) as ClipReview[]),
    considered: clips?.length ?? 0,
  });
});
reviewRoutes.put("/:id", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (
    !body ||
    !["planned", "done", "later"].includes(body.state) ||
    typeof body.nextStep !== "string" ||
    body.nextStep.length > 1000
  )
    return c.json({ error: "Choose a review state and a next step up to 1,000 characters." }, 400);
  const userId = c.get("userId"),
    id = c.req.param("id");
  const { data: clip } = await supabase
    .from("clips")
    .select("id")
    .eq("id", id)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!clip) return c.json({ error: "Clip not found" }, 404);
  const { error } = await supabase.from("clip_reviews").upsert(
    {
      user_id: userId,
      clip_id: id,
      state: body.state,
      next_step: body.nextStep.trim(),
      revisit_at:
        body.state === "later" ? new Date(Date.now() + 7 * 86_400_000).toISOString() : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,clip_id" },
  );
  if (error) return c.json({ error: "Could not save your next step" }, 500);
  return c.json({ ok: true });
});
