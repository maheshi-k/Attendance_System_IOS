import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [react(), tailwindcss()],
    define: {
      __OFFICE_CONFIG__: JSON.stringify({
        startHour: Number(env.OFFICE_START_HOUR),
        startMinute: Number(env.OFFICE_START_MINUTE),
        closeHour: Number(env.OFFICE_CLOSE_HOUR),
        closeMinute: Number(env.OFFICE_CLOSE_MINUTE),
      }),
    },
  };
});
