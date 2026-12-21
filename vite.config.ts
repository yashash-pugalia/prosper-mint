import adapter from "@sveltejs/adapter-auto";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import pkg from "./package.json" with { type: "json" };

const sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(
      sha ? `${pkg.version} (${sha})` : pkg.version,
    ),
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      // Consult https://kit.svelte.dev/docs/integrations#preprocessors
      // for more information about preprocessors
      preprocess: vitePreprocess(),
      inspector: true,
      version: { name: process.env.VERCEL_GIT_COMMIT_SHA },
      // adapter-auto only supports some environments, see https://kit.svelte.dev/docs/adapter-auto for a list.
      // If your environment is not supported or you settled on a specific environment, switch out the adapter.
      // See https://kit.svelte.dev/docs/adapters for more information about adapters.
      adapter: adapter(),
    }),
  ],
});
