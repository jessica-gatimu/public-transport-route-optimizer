# Public Transport Route Optimizer

Plan matatu and bus journeys around Nairobi: fastest, cheapest or fewest transfers, with peak and off-peak fares. Commuters search, save their history and rate routes. Admins manage routes, stages and fares and view reports.

It runs as a Node.js (Express) server with a MySQL database. The web pages are in `public/`.

## Run it locally

You need Node.js 18 or newer and MySQL. The MySQL that comes with XAMPP works.

1. Start MySQL (in XAMPP, click **Start** next to MySQL).
2. Copy `.env.example` to `.env` and fill it in. With XAMPP's defaults, `DB_USER=root` and an empty `DB_PASSWORD` work. Set `SESSION_SECRET` to a long random string.
3. Install the dependencies, create the database and start the server:

   ```
   npm install
   npm run db:init
   npm start
   ```

4. Open http://localhost:3000 (or whatever `PORT` you set).

`npm run db:init` creates the database and its tables from `schema.sql` and loads sample data. If users already exist, it adds no sample data. It is safe to run again, and it upgrades a database made from an older `schema.sql`.

Sample logins (change the admin password before anyone else uses the app):

| Role     | Email                       | Password  |
|----------|-----------------------------|-----------|
| Admin    | admin@routeoptimizer.co.ke  | Admin@123 |
| Commuter | demo@example.com            | Demo@123  |

Opening the HTML files directly (`file://`) no longer works. The pages need the server.

## Layout

| Path                   | What it is                                             |
|------------------------|--------------------------------------------------------|
| `server.js`            | Express server: the JSON API under `/api` and the pages |
| `db.js`                | MySQL connection pool, configured from `.env`          |
| `lib/planner.js`       | Route search (up to 2 transfers) and peak-hour rules   |
| `scripts/init-db.js`   | Creates and seeds the database                         |
| `schema.sql`           | Table definitions                                      |
| `public/`              | HTML pages, `app.js` (shared front-end code), CSS      |
