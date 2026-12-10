import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../transcript.js", () => ({ fetchTranscript: vi.fn() }));
vi.mock("../creator-research.js", () => ({
  researchText: vi.fn().mockResolvedValue("Source-linked notes"),
  DOSSIER_PROMPT: "brief",
}));
import { fetchTranscript } from "../transcript.js";
import { researchText } from "../creator-research.js";
import { readCreatorVideo } from "../creator-transcripts.js";
const source = {
  id: "abc",
  url: "https://youtube.com/watch?v=abc",
  title: "An idea",
  text: "Description",
  publishedAt: "2026-01-01",
  popularity: 2,
  links: [],
};
beforeEach(() => vi.clearAllMocks());
describe("creator video evidence", () => {
  it("analyzes the spoken content when captions are available", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue({
      text: "The concrete advice is to interview one customer.",
      truncated: false,
    } as never);
    const result = await readCreatorVideo(source);
    expect(result.analysisBasis).toBe("transcript");
    expect(researchText).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ text: expect.stringContaining("interview one customer") }),
      1200,
    );
  });
  it("labels unavailable captions as description-only", async () => {
    vi.mocked(fetchTranscript).mockRejectedValue(new Error("captions unavailable"));
    const result = await readCreatorVideo(source);
    expect(result).toMatchObject({
      analysisBasis: "description",
      text: "Description",
      analysisTruncated: false,
    });
  });
  it("marks long captions as partial rather than claiming a complete read", async () => {
    vi.mocked(fetchTranscript).mockResolvedValue({
      text: "a".repeat(61000),
      truncated: false,
    } as never);
    expect(await readCreatorVideo(source)).toMatchObject({
      analysisBasis: "transcript",
      analysisTruncated: true,
    });
  });
});
