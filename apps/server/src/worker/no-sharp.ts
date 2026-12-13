// Stands in for `sharp` in the Worker bundle (wrangler alias): a native module
// cannot run on Workers. Importing it fails, so services/tiling.ts falls back
// to no tiling — the same as before the move, when sharp was never bundled either.
throw new Error("sharp is not available on Cloudflare Workers");
