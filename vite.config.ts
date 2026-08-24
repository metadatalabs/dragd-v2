import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  process.env.VITE_HTML_FACTORY_ADDRESS ||= env.VITE_HTML_FACTORY_ADDRESS || "0xff228259deeedba7047c758cf5b798bdb0f70787";
  process.env.VITE_BLOCK_EXPLORER_URL ||= env.VITE_BLOCK_EXPLORER_URL || "https://etherscan.io";
  return {
    base: "./",
    plugins: [{
      name: "remove-deploy-cli",
      transform(code, id) {
        if (!id.endsWith("/deploy.mjs")) return;
        return code.replace(/\/\* CLI_START \*\/[\s\S]*\/\* CLI_END \*\//, "");
      },
    }],
    build: {
      outDir: "docs",
      rollupOptions: { input: ["index.html", "gateway.html", "factory.html"] },
      modulePreload: { polyfill: false },
      minify: "terser",
      terserOptions: {
        compress: { passes: 3 },
        format: { comments: false },
        mangle: true,
      },
    },
  };
});
