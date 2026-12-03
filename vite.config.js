import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
const target = `http://127.0.0.1:${process.env.PATHLY_API_PORT || '8787'}`;
const proxy = { '/api': { target, changeOrigin: false }, '/_AMapService': { target, changeOrigin: false } };
export default defineConfig({ plugins: [vue()], server: { proxy }, preview: { proxy } });
