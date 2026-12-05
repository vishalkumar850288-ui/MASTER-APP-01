import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The Admin Panel is deployed at the domain root (Vercel ZIP deploy).
  // GitHub Actions builds must use the same root-relative asset paths.
  base: "/",
});
