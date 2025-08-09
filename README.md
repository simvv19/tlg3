# Telegram Auth (Render-ready)

Déploiement **en 1 service** sur Render : Express sert l'API **et** le build React.

## Structure
```
telegram-auth-render/
├─ server.mjs           # Backend Express + GramJS + statique
├─ package.json         # scripts (postinstall build le front)
├─ .env.example         # variables à copier en .env
├─ render.yaml          # déploiement Render (plan gratuit ok)
└─ client/              # Frontend Vite + React
   ├─ index.html
   ├─ vite.config.js
   └─ src/
      ├─ main.jsx
      └─ App.jsx
```

## Local
```
cp .env.example .env
npm install
npm run dev
# ouvre http://localhost:3001 (API + front)
# tests mock: http://localhost:3001/?mock=1&test=1
```

## Render
1) Crée un nouveau **Web Service** depuis ce repo (ou upload zip).
2) **Build Command**: `npm install`
3) **Start Command**: `node server.mjs`
4) Ajoute les env vars: `TG_API_ID`, `TG_API_HASH`. (Optionnel: `DB_PATH=/data/sessions.db` + disque persistant).
5) Health check: `/healthz`

Le front appelle l'API en **same-origin** via `/api`, pas besoin de config spéciale.
