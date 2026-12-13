// Stands in for `sharp` in the Worker bundle (wrangler alias): a native module
// cannot run on Workers. Importing it fails, so services/tiling.ts falls back
// to no tiling — as on Vercel, where sharp was never bundled either.
throw new Error("sharp is not available on Cloudflare Workers");
