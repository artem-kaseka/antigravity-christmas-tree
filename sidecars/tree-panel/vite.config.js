import { defineConfig } from "vite";

function classicScriptPlugin() {
  return {
    name: "classic-defer-script",
    enforce: "post",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        /<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g,
        '<script defer src="$1"></script>'
      );
    },
  };
}

export default defineConfig({
  base: "/",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        format: "iife",
        inlineDynamicImports: true,
        entryFileNames: "app-[hash].js",
      },
    },
  },
  plugins: [classicScriptPlugin()],
});
