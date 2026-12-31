import { Hono } from "hono";
import type { AppEnv } from "../env.js";
import { authMiddleware } from "../middleware/auth.js";
import { libraryClips } from "../lib/library.js";
import { supabase } from "../lib/supabase.js";
import { PLAN_LIMITS } from "@cliphy/shared";
import type { UsageInfo } from "@cliphy/shared";

export const usageRoutes = new Hono<AppEnv>();

usageRoutes.use("*", authMiddleware);

// GET / — Return usage info for the current user
usageRoutes.get("/", async (c) => {
  const userId = c.get("userId");

  const { data: user, error } = await supabase
    .from("users")
    .select(
      "plan, monthly_summary_count, monthly_count_reset_at, monthly_limit_bonus, bonus_credits",
    )
    .eq("id", userId)
    .single();

  if (error || !user) {
    return c.json({ error: "User not found" }, 404);
  }

  const plan = (user.plan as "free" | "pro") ?? "free";
  // Effective monthly cap = plan limit + recurring admin bonus.
  const limit = PLAN_LIMITS[plan] + ((user.monthly_limit_bonus as number) ?? 0);
  const bonusCredits = (user.bonus_credits as number) ?? 0;

  // If the reset date is before the 1st of this month, the count has effectively reset
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  const monthStartStr = monthStart.toISOString().slice(0, 10);
  const used = user.monthly_count_reset_at < monthStartStr ? 0 : user.monthly_summary_count;

  // Total time saved: sum of video_duration_seconds for completed summaries
  const { data: timeSaved } = await libraryClips("video_duration_seconds")
    .eq("user_id", userId)
    .eq("status", "completed")
    .is("deleted_at", null)
    .not("video_duration_seconds", "is", null);

  const totalTimeSavedSeconds = (timeSaved ?? []).reduce(
    (sum, row) => sum + ((row.video_duration_seconds as number) ?? 0),
    0,
  );

  const usage: UsageInfo = {
    used,
    limit,
    plan,
    resetAt: user.monthly_count_reset_at,
    totalTimeSavedSeconds,
    bonusCredits,
  };

  return c.json({ usage });
});
