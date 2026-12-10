# Kemun Addis — Digital Menu

The public menu is `index.html`. The admin dashboard is `admin.html`.

## Running the site with the admin dashboard

The admin page needs the small built-in server (Node.js 18 or newer, no `npm install` needed):

```bash
KEMUN_ADMIN_PASSWORD='choose-a-strong-password' node server.js
```

- Menu: http://localhost:3000/
- Admin: http://localhost:3000/admin (type it in the address bar, for example `kemun.com/admin`. It is not linked from the public site.)

If you start it without `KEMUN_ADMIN_PASSWORD`, a password is generated and printed once in the terminal.
You can change it later under **Settings** in the admin page.

### What the admin can do

- **Dashboard**: customers (different devices) and visits for today, this month and this year, a chart of customers per month for any year, and a visits-per-year table.
- **Menu items**: edit prices inline, mark dishes sold out or available, add new dishes, edit any dish, and remove dishes.
- **Pictures**: change each dish's photo and the Breakfast, Lunch and Dinner card photos (JPG, PNG or WebP, up to 5 MB).
- **Settings**: change the admin password, or reset the menu back to the original sheet.

Changes show up on the public menu right away.

### Where data is kept

- `data/` holds `menu.json` (live menu), `visits.json` (visit counts) and `admin.json` (password hash). Set `KEMUN_DATA_DIR` to store it somewhere else.
- `uploads/` holds uploaded pictures.

Both folders are git-ignored. Back them up. Visits are counted anonymously: each browser gets a random id, stored only as a hash, and bots are skipped.

Run it behind HTTPS (for example, a reverse proxy) when it is on the internet, so the admin password is not sent in plain text.

Opened without the server (for example, by double-clicking `index.html`), the menu still works with the built-in prices, but admin changes and visit counting are unavailable.
