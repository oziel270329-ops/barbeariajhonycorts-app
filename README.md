# Sistema de Barbearia — Firebase + GitHub Pages

## 1. Criar o projeto no Firebase (guarda os dados)

1. Acesse https://console.firebase.google.com e faça login com um Google (pode ser o e-mail dedicado que você criar).
2. "Criar projeto" → dê um nome (ex: `barbearia-app`) → pode desativar o Google Analytics → Criar.
3. No menu lateral, clique em **Firestore Database** → **Criar banco de dados** → escolha **modo de produção** → escolha a região `southamerica-east1` (São Paulo) → Ativar.
4. Vá em **Firestore Database > Regras** e substitua pelo conteúdo abaixo (libera leitura/escrita apenas no documento do sistema — suficiente para o teste com seu amigo; depois dá pra travar mais):

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /barbearia/{doc} {
         allow read, write: if true;
       }
     }
   }
   ```
   Clique em **Publicar**.

5. Volte em **Configurações do projeto** (ícone de engrenagem) → role até "Seus apps" → clique no ícone **`</>`** (Web) → dê um apelido → **Registrar app**.
6. Vai aparecer um bloco `firebaseConfig = {...}`. Copie os valores e cole no arquivo `src/firebase.js` deste projeto, substituindo os `"COLE_AQUI"`.

## 2. Rodar localmente para testar

Com [Node.js](https://nodejs.org) instalado:

```bash
npm install
npm run dev
```

Abre em `http://localhost:5173`. Teste o painel e a "Página do cliente" antes de publicar.

## 3. Subir para o GitHub

1. Crie uma conta/e-mail dedicado (se ainda não tiver) e um repositório novo em https://github.com/new — marque como **público**, nome sugerido: `barbearia-app`.
2. No arquivo `vite.config.js`, troque `NOME-DO-REPOSITORIO` pelo nome exato que você deu ao repositório.
3. No terminal, dentro da pasta do projeto:

   ```bash
   git init
   git add .
   git commit -m "primeira versão"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/barbearia-app.git
   git push -u origin main
   ```

## 4. Publicar no GitHub Pages (gera o link público)

```bash
npm run deploy
```

Isso cria uma branch `gh-pages` com o site já pronto. Depois:

1. No GitHub, vá em **Settings > Pages** do repositório.
2. Em "Branch", selecione `gh-pages` e salve.
3. Em alguns minutos o link fica ativo, algo como:
   `https://SEU-USUARIO.github.io/barbearia-app/`

Esse é o link que você coloca no WhatsApp Business (mensagem automática) e na bio do Instagram. A "Página do cliente" já funciona nele — quando alguém agenda, aparece na hora no seu painel, em qualquer aparelho logado no mesmo Firebase.

## Sempre que editar o código

```bash
npm run deploy
```
publica a versão mais nova.
