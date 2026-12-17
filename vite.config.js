import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const url = env.VITE_SUPABASE_URL;
  const appEnv = (env.VITE_APP_ENV || process.env.VITE_APP_ENV || "").trim().toLowerCase();
  const isStaging = appEnv === "staging" || appEnv === "test";
  const proxy = url
    ? {
        "/api/veilboard/dice": {
          target: url,
          changeOrigin: true,
          rewrite: () => "/functions/v1/roll-dice",
          configure(server) {
            server.on("proxyReq", (request) => request.removeHeader("origin"));
          },
        },
      }
    : undefined;
  return {
    plugins: [
      {
        name: "veilboard-env-seo",
        transformIndexHtml(html) {
          if (!isStaging) return html;
          return html
            .replace(
              "<title>VeilBoard · 线索台面</title>",
              "<title>[内测] VeilBoard · 线索台面</title>",
            )
            .replace(
              "</head>",
              '    <meta name="robots" content="noindex, nofollow" />\n  </head>',
            );
        },
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "robots.txt",
            source: isStaging
              ? "User-agent: *\nDisallow: /\n"
              : "User-agent: *\nAllow: /\n",
          });
        },
      },
    ],
    build: { target: "es2022", sourcemap: isStaging ? "hidden" : false },
    server: {
      strictPort: true,
      proxy,
    },
    preview: { proxy },
  };
});
