export interface CreatorSource {
  analysisBasis?: "transcript" | "description";
  analysisTruncated?: boolean;
  analysis?: string;
  id: string;
  url: string;
  title: string;
  text: string;
  publishedAt: string;
  popularity: number;
  links: string[];
}
export interface CreatorDossier {
  id: string;
  platform: "x" | "youtube";
  handle: string;
  status: "queued" | "importing" | "analyzing" | "completed" | "failed";
  profile: { name: string; description: string; url: string } | null;
  report: string | null;
  coverage: string | null;
  source_count: number;
  error: string | null;
  created_at: string;
}
