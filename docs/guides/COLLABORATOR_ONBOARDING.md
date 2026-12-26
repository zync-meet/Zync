# The contributor card on the landing page

`src/components/landing/ContributorTicket.tsx` asks for a GitHub name, shows the public GitHub profile, and sends name and email address to `/api/collaborator` (`backend/routes/collaboratorRoutes.js`). The server checks them and writes an email to `ADMIN_EMAIL`. A maintainer answers; nothing is given access by itself.
