import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    https:{
      key: "./certs/localhost+2-key.pem",
      cert: "./certs/localhost+2.pem",
    },
    host: true,
    port: 5173,
  },
});
