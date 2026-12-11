import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { hostedAvailabilityNavigation } from "./src/lib/hostedAvailability";

const STUB_ID = "\0usercue-server-stub";

function stubServerPackage(): Plugin {
  return {
    name: "stub-usercue-server",
    enforce: "pre",
    resolveId(id) {
      if (id === "@usercue/server") return STUB_ID;
    },
    load(id) {
      if (id === STUB_ID) return "export {}";
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const codespacesDomain = env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
  const allowedHosts = [
    env.PUBLIC_URL ? new URL(env.PUBLIC_URL).hostname : "",
    codespacesDomain ? `.${codespacesDomain}` : "",
    ...(env.VITE_ALLOWED_HOSTS ?? "").split(","),
  ]
    .map((host) => host.trim())
    .filter(Boolean);
  const apiTarget = env.API_URL ?? "http://localhost:3000";

  const proxy = { target: apiTarget, xfwd: true };

  return {
    plugins: [
      stubServerPackage(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: "autoUpdate",
        manifest: false,
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,woff2}"],
          globIgnores: [
            "**/staff-*.js",
            "**/node_modules/**/*",
            "**/Embed-*.js",
            "**/altcha-*.js",
            "**/gemoji-*.js",
            "**/geist-{cyrillic,cyrillic-ext,latin-ext,vietnamese}-*.woff2",
            "**/{azure,roblox,link-preview-template}.svg",
          ],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/staff-[^/]+\.js$/,
              handler: "CacheFirst",
              options: {
                cacheName: "staff-pages",
                expiration: { maxEntries: 32, maxAgeSeconds: 30 * 24 * 60 * 60 },
              },
            },
          ],
          navigateFallbackDenylist: [
            /^\/_usercue\//,
            hostedAvailabilityNavigation,
            /^\/api\//,
            /^\/uploads\//,
            /^\/embed\//,
            /^\/post\/\d+\.json(?:\?|$)/,
            /^\/sso(?:\/link)?\/?(?:\?|$)/,
          ],
        },
        devOptions: {
          enabled: env.PWA_DEV === "true",
          suppressWarnings: true,
        },
      }),
    ],
    cacheDir: "../../node_modules/.vite/web",
    clearScreen: false,
    server: {
      host: true,
      allowedHosts,
      port: 5173,
      strictPort: true,
      watch: {
        usePolling: env.VITE_USE_POLLING === "true",
      },
      proxy: {
        "/api": { ...proxy, ws: true },
        "/uploads": proxy,
        "^/post/\\d+\\.json(?:\\?|$)": proxy,
        "^/sso(?:/link)?/?(?:\\?|$)": proxy,
      },
    },
    build: {
      target: "es2022",
      rolldownOptions: {
        output: {
          chunkFileNames: (chunk) =>
            ["Admin", "Dashboard", "Reports", "Settings", "Tasks", "Welcome", "updates"].includes(
              chunk.name,
            )
              ? "assets/staff-[name]-[hash].js"
              : "assets/[name]-[hash].js",
        },
      },
    },
  };
});
