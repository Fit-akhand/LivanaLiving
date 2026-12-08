# Livana Living: web app

React, Vite and Tailwind. It talks only to the Livana Living API.

- `npm run dev`: http://localhost:5183. Calls to `/api` are passed to http://localhost:5011, so the browser
  stays on one origin. Do not set `VITE_API_URL` to a full address during development.
- `npm run build`: production files in `dist/`.
- `npm run build:app`: build for the phone apps, using `.env.app`.

Sign-in uses two HttpOnly cookies: a 15 minute access token (`livana_token`) and a refresh token
(`livana_refresh`, sent only to `/api/auth`) that lasts 1 day, or 15 days with "Keep me signed in". The app
renews the access token itself (`src/services/apiClient.js`). The API decides what each role may do; checks
in the web app only hide buttons.

Colours and fonts are set in `src/styles/index.css`; the business name and tagline in `src/config/brand.js`.
