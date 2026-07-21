import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// IMPORTANTE: troque "NOME-DO-REPOSITORIO" pelo nome exato do repositório
// que você criar no GitHub. Ex: se o repo for "barbearia-app",
// o base fica "/barbearia-app/".
// Esse caminho só é usado quando você publica (npm run deploy) —
// enquanto testa localmente (npm run dev), o link continua limpo.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === "build" ? "/barbeariajhonycorts-app/" : "/",
}));
