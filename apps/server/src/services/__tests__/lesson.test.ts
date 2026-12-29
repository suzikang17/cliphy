import { describe, expect, it } from "vitest";
import { lessonRequest, parseLesson } from "../lesson.js";

describe("parseLesson", () => {
  it("reads a lesson and its prompt", () => {
    expect(
      parseLesson(
        '{"teaches": true, "lesson": " Write the hook first. ", "prompt": "Help me [x]."}',
      ),
    ).toEqual({ lesson: "Write the hook first.", prompt: "Help me [x]." });
  });

  it("reads an answer wrapped in a code fence or words", () => {
    expect(
      parseLesson('Here it is:\n```json\n{"teaches": true, "lesson": "A", "prompt": "B"}\n```'),
    ).toEqual({ lesson: "A", prompt: "B" });
  });

  it("gives nothing when the post teaches nothing", () => {
    expect(parseLesson('{"teaches": false, "lesson": "", "prompt": ""}')).toBeNull();
  });

  it("gives nothing for a half answer or one it can't read", () => {
    expect(parseLesson('{"teaches": true, "lesson": "A", "prompt": ""}')).toBeNull();
    expect(parseLesson("not json")).toBeNull();
    expect(parseLesson('{"teaches": "yes", "lesson": "A", "prompt": "B"}')).toBeNull();
  });

  it("keeps a long answer to size", () => {
    const got = parseLesson(
      JSON.stringify({ teaches: true, lesson: "l".repeat(900), prompt: "p".repeat(5000) }),
    );
    expect(got?.lesson).toHaveLength(400);
    expect(got?.prompt).toHaveLength(2000);
  });
});

describe("lessonRequest", () => {
  it("carries the post, its author and title", () => {
    const req = lessonRequest({ author: "dan", title: "SEO", text: "Do X then Y." });
    expect(req).toContain("Author: dan");
    expect(req).toContain("Title: SEO");
    expect(req).toContain("Do X then Y.");
  });
});
