# Streetlight Reporter

A simple, beginner-friendly web app built with plain **HTML, CSS, and JavaScript** + **Supabase** (Database, Storage, and Auth) + **Leaflet.js / OpenStreetMap**.

## Files Included

- `index.html` & `app.js` — Citizen report page (no login required, GPS + Demo Grid Map, camera/file upload, 30m duplicate check).
- `admin.html` & `admin.js` — Municipal repair crew dashboard (Supabase Email/Password login, map + table view, status updates).
- `config.js` — Put your `SUPABASE_URL` and `SUPABASE_ANON_KEY` here.
- `supabase-setup.sql` — SQL script to create the `reports` table, RLS policies, confirmation counter function, and `streetlight-photos` bucket.
- `styles.css` — Shared responsive styling.

---

## Step-by-Step Setup

### 1. Create a Supabase Project
1. Go to [supabase.com](https://supabase.com) and create a free project.
2. Open **SQL Editor** in the left sidebar → click **New Query**.
3. Copy and paste the entire contents of `supabase-setup.sql` and click **Run**.

### 2. Add Your API Keys to `config.js`
1. In Supabase, go to **Project Settings** (gear icon) → **API**.
2. Copy **Project URL** and **anon public** key.
3. Open `config.js` and replace `YOUR_SUPABASE_PROJECT_URL` and `YOUR_SUPABASE_ANON_KEY`.

### 3. Create an Admin Account (for `admin.html`)
1. In Supabase, go to **Authentication** → **Users**.
2. Click **Add user** → **Create new user**.
3. Enter an email and password (for example, `crew@city.gov`).
4. Use this email and password to log in on `admin.html`.

### 4. Run the App Locally
Because browser GPS and ES modules/CORS work best over HTTP rather than `file://`, run a tiny local server in this folder:

- **Using Python:**
  ```bash
  python3 -m http.server 8000
  ```
  Then open `http://localhost:8000` in your browser.
- **Or using VS Code:** Install the **Live Server** extension and click **Go Live** on `index.html`.
