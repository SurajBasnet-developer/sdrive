# Deploying PaperVault (My Drive) on cPanel with MySQL

PaperVault automatically switches to **MySQL / MariaDB** whenever your `.env` includes `DB_HOST`, `DB_NAME`, and `DB_USER`. On first boot it automatically creates all tables (`users`, `categories`, `folders`, `documents`, `settings`, `sessions`, `activity_logs`) and loads the starter folders and sample PDF files. Existing databases automatically receive the new `folders` table and Drive columns on startup.

## Quick 5-Step Setup

1. **Create a MySQL Database in cPanel**
   - Go to **cPanel → MySQL® Databases**.
   - Create a database (for example, `yourusername_papervault`).
   - Create a MySQL user with a strong password and assign it **All Privileges** on that database.
   - *(Optional)* If you prefer importing tables manually, open **phpMyAdmin**, select the database, and import `database/schema.sql`. Otherwise the app creates/migrates all tables automatically on startup.

2. **Upload the Project Files**
   - Upload all project files (excluding `node_modules` and `data/`) into your app folder (for example, `/home/yourusername/papervault`).

3. **Configure `.env` (or cPanel Environment Variables)**
   Copy `.env.example` to `.env` and fill in your database details:
   ```env
   NODE_ENV=production
   APP_URL=https://yourdomain.com
   SESSION_SECRET=replace-with-a-long-random-string
   DB_HOST=localhost
   DB_PORT=3306
   DB_NAME=yourusername_papervault
   DB_USER=yourusername_dbuser
   DB_PASSWORD=your_database_password
   ```

4. **Install & Build in cPanel Terminal**
   Inside `/home/yourusername/papervault`, run:
   ```bash
   npm install && npm run build:cpanel
   ```
   This builds the frontend and bundles the backend into plain JavaScript (`server.mjs`).

5. **Start via cPanel → Setup Node.js App**
   - Choose Node.js **20+** or **22+**.
   - Set **Application root** to `/home/yourusername/papervault`.
   - Set **Application URL** to your domain or subdomain.
   - Set **Application startup file** to `server.mjs`.
   - Click **Start App** and open your domain.
   - Click **Claim Admin Account** to create your administrator login.

## Notes
- Uploaded files (PDF, Word, Excel, PowerPoint, CSV, Markdown, text, images, ZIP) are stored inside `data/uploads/` on your cPanel server disk so they persist across restarts.
- Users can sign in from any phone, tablet, or computer, scan QR codes, and download public files directly from anywhere.
