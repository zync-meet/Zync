# The database: MongoDB Atlas

Zync needs a real MongoDB. Oracle's MongoDB-compatible database is not enough: it does not support the index that stops double chat messages.

## 1. Create it

On [cloud.mongodb.com](https://cloud.mongodb.com), signed in:

1. **Create a cluster.** *Free* (512 MB) is enough to start. *Flex* (5 GB) can be chosen later without moving anything. Pick the region closest to the Render server. It runs in Oregon, so take **AWS, Oregon (us-west-2)**.
2. **Database Access:** add a user with a long, generated password and the role *Read and write to any database*.
3. **Network Access:** add
   - the addresses of the server: in Render, open the service, then **Connect > Outbound**
   - your own address, for the copy in step 2. Remove it afterwards.
4. **Connect > Drivers:** copy the address that starts with `mongodb+srv://` and put the password in.
5. **Turn on backups** (next to *Backup: Inactive* on the cluster page). For a free cluster this costs $0.10 a day, at most $3 a month, and keeps the last 4 daily copies. Flex includes backups.

Never write the address in a file that goes to GitHub: it contains the password.

## 2. Move the data

On your computer, with Node 26 and the new version of the project. As long as it is not merged, that is the branch `claude/lucid-fermi-oy58uw`:

1. In Oracle Cloud, start the database if it is stopped, and allow your own address in its access list.
2. Suspend the Zync server in Render, so nothing changes during the copy.
3. In the folder `backend`, run `npm ci`, and put both addresses in the file `backend/.env`:

   ```
   SOURCE_URI=the old address (MONGO_URI in Render)
   TARGET_URI=the new address
   ```

4. In the same folder, copy and compare:

   ```bash
   node scripts/ops/copy-database.js
   ```

It only reads the old database, and stops if the new one already has data. At the end it must say **"all documents are the same in both databases"**. After an interruption, run it again with `--again`.

## 3. Switch

1. In Render, set `MONGO_URI` to the new address and resume the server.
2. Open `/health`: it must say `"database":{"connected":true}`.
3. Sign in and look at your projects, notes and chats.
4. Remove both addresses from `backend/.env` and your own address from Network Access.
5. Keep the Oracle database for some weeks as an extra copy.

To go back, set `MONGO_URI` to the old address. Changes made in the meantime stay in the new one.

## Indexes

The server builds missing indexes each time it starts and writes problems to its log, such as `Index not built: users (email)` when two accounts have the same address. To see them yourself, run `node backend/scripts/ops/ensure-indexes.js` with `MONGO_URI` in `backend/.env`.

## Firebase

Zync uses Firebase only to sign people in and for push messages. An older version also kept a copy of all teams in Firestore, where every signed-in person could read and change it. Close it once:

1. [Firebase console](https://console.firebase.google.com) > **Firestore Database > Rules**: replace everything with the content of [`firestore.rules`](../../firestore.rules) and press **Publish**.
2. If **Storage** is set up, do the same there with [`storage.rules`](../../storage.rules).
3. When the new version is live, delete the collections `teams` and `users` in Firestore. The real data is in MongoDB.
