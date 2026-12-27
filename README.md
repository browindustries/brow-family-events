# Brow Family Events

Thanksgiving and Christmas 2027 for the Brow family: seats, menu, rooms, gift exchange, shared costs, directions and a birthday card chain.

Live at https://browindustries.github.io/brow-family-events/

- `index.html`, `assets/app.js`, `assets/style.css`: the page. No build step, edit and push.
- `assets/scene.js`: the 3D table (three.js). Each household that RSVPs gets a painted chair and a place card.
- `assets/store.js`: connection to the family database.
- `db/`: database schema and starter content.
- Email, reminders and card checkout run on a small server in the "Brow Family Events Database" Lovable project. The database queues each message, the server sends it.

No names, addresses or birthdays belong in this repo, it is public. They live in the database and only load with the family code. Dates, the house, costs and the menu are changed from the Organizer panel on the site. Never commit the family or organizer code.

Run `./release.sh` before each push so browsers never mix old and new files.

To run it locally: `python3 -m http.server` and open http://localhost:8000.
To update three.js: `npm install && npm run three`.
