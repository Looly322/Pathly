import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
const proxy = { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false }, '/_AMapService': 'http://127.0.0.1:8787' };
export default defineConfig({ plugins: [vue()], server: { proxy }, preview: { proxy } });
