import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async () => ({
  plugins: [react(), tailwindcss()],

  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },

  build: {
    target: ["es2021", "chrome105", "safari14"],
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "tiptap",
              test: /node_modules[\\/]@tiptap[\\/](react|starter-kit|markdown|extension-(link|image|placeholder|task-list|task-item|table|table-row|table-cell|table-header|code-block-lowlight))[\\/]/,
            },
            {
              name: "highlight",
              test: /node_modules[\\/](lowlight|highlight\.js)[\\/]/,
            },
            {
              name: "react-vendor",
              test: /node_modules[\\/](react|react-dom)[\\/]/,
            },
            {
              name: "tauri",
              test: /node_modules[\\/]@tauri-apps[\\/](api|plugin-dialog|plugin-opener)[\\/]/,
            },
          ],
        },
      },
    },
    sourcemap: false,
    chunkSizeWarningLimit: 1000,
  },

  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "@tiptap/react",
      "@tiptap/starter-kit",
      "@tiptap/markdown",
      "lowlight",
      "@tauri-apps/api/mocks",
    ],
  },
}));
