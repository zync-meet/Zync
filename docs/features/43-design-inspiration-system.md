# 43 — Design

The page **Design** shows about 3,400 saved designs of others, from Dribbble, SiteInspire, Lapa Ninja and Awwwards. A click opens the original.

- **Screen:** `src/components/views/DesignView.tsx`.
- **Server:** `GET /api/inspiration?q=&site=&page=` in `backend/routes/inspirationRoutes.js`. `backend/services/designCollection.js` searches the file `backend/data/inspiration.json`.
- The pictures come straight from the sites, so their addresses must be allowed in `vercel.json` and `backend/config/csp.js`.

**To renew the collection**, on your own computer (it opens a browser, which the live server does not have):

```bash
cd backend && node scripts/maintenance/generate-inspiration.js
```

The page does not search the sites live. An earlier version tried, but the live server has no browser for it, so it never found anything there.

**Tested in** `tests/design.spec.ts`.
