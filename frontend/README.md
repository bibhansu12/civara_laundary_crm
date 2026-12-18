# Civara Laundry CRM — Frontend

React + Vite frontend for the Civara Laundry CRM.

## Getting started

```bash
npm install
npm run dev
```

## Folder structure

```
frontend/
├── public/                 # Static assets served as-is
├── src/
│   ├── assets/             # Images, icons, fonts
│   ├── components/
│   │   ├── common/         # Reusable UI (buttons, inputs, modals...)
│   │   └── layout/         # Layout components (navbar, sidebar...)
│   ├── context/            # React context providers
│   ├── hooks/              # Custom hooks
│   ├── pages/              # Route-level pages
│   ├── routes/             # Route definitions / guards
│   ├── services/           # API calls
│   ├── styles/             # Global styles
│   ├── utils/              # Helpers and constants
│   ├── App.jsx
│   └── main.jsx
├── .env.example
├── .gitignore
├── index.html
├── package.json
└── vite.config.js
```
