import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  process.env.VITE_HTML_FACTORY_ADDRESS ||= env.VITE_HTML_FACTORY_ADDRESS || "0x0000000000000000000000000000000000000000";
  process.env.VITE_BLOCK_EXPLORER_URL ||= env.VITE_BLOCK_EXPLORER_URL || "https://sepolia.etherscan.io";
  return {
    plugins: [{
      name: "remove-deploy-cli",
      transform(code, id) {
        if (!id.endsWith("/deploy.mjs")) return;
        return code.replace(/\/\* CLI_START \*\/[\s\S]*\/\* CLI_END \*\//, "");
      },
    }],
    build: {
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
