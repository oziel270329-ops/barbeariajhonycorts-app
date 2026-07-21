import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

// 1. Vá em https://console.firebase.google.com
// 2. Crie um projeto (pode ser gratuito, plano "Spark")
// 3. Dentro do projeto: ⚙️ Configurações do projeto > role até "Seus apps" > ícone "</>" (Web)
// 4. Copie o objeto firebaseConfig que aparecer e cole aqui embaixo, substituindo tudo:
const firebaseConfig = {
  apiKey: "COLE_AQUI",
  authDomain: "COLE_AQUI",
  projectId: "COLE_AQUI",
  storageBucket: "COLE_AQUI",
  messagingSenderId: "COLE_AQUI",
  appId: "COLE_AQUI",
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
