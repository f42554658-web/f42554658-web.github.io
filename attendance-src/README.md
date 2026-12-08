# Attendance Keeper (source)

This folder is the single source of truth for the app served at
https://f42554658-web.github.io/attendance/

It is a static build: `npm install && npm run build`, then publish
`.output/public` as the site root under `/attendance/`, with `_shell.html`
renamed to `index.html`, plus `sw.js` and the workbox runtime from
`dist/client/`. `.github/workflows/deploy.yml` inside this folder documents
the exact steps. GitHub only runs workflows from the repository root, so this
one never runs on its own.

The built output lives in `public/attendance/` at the repository root.
