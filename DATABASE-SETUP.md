# Database setup

## 1. Allow the new features (needed now, 2 minutes)

The new features save data in two new places next to `wishes`:

| Place      | What's in it                              |
|------------|-------------------------------------------|
| `settings` | your "day one" date for the days-together counter |
| `photos`   | memory photos (kept apart so the list stays fast) |

Your current database rules only open up `wishes`, so saving the day-one date is
refused (the app tells you so). To fix it:

1. Open the [Firebase console](https://console.firebase.google.com/) → your project →
   **Realtime Database** → **Rules**.
2. You'll see a block for `"wishes"`. Copy its `.read` / `.write` lines and add two
   sibling blocks with the same values, for example:
   ```json
   {
     "rules": {
       "wishes":   { ".read": true, ".write": true },
       "photos":   { ".read": true, ".write": true },
       "settings": { ".read": true, ".write": true }
     }
   }
   ```
   (Keep whatever values your `"wishes"` block already has — the point is that
   `photos` and `settings` match it.)
3. Press **Publish**.

## 2. Lock the list to just the two of you (recommended)

With rules like the above, anyone who finds the site can read and change the list.
These steps add Google sign-in so only your two accounts can open it.

Do them **in this order**. Changing the database rules before sign-in works would lock
both of you out of the live site.

1. **Turn on Google sign-in.** Firebase console → **Authentication** → **Get started** →
   **Sign-in method** → **Google** → Enable → Save.
2. **Allow your website's address.** Authentication → **Settings** → **Authorized domains** →
   add the domain the site is hosted on (for example `yourname.github.io`).
   `localhost` is already there.
3. **Switch it on in `app.js`.** Near the top:
   ```js
   const REQUIRE_SIGN_IN = true;
   const ALLOWED_ACCOUNTS = {
     "kirti's-email@gmail.com": "kirti",
     "amol's-email@gmail.com": "amol",
   };
   ```
   Signing in also tells the app who's who, so hearts are set automatically.
4. **Upload the updated site** and both sign in once to check everything shows up.
5. **Lock the database.** Open `database.rules.json` and use find-and-replace to swap every
   `KIRTI_EMAIL_HERE` and `AMOL_EMAIL_HERE` for the same two emails, then paste it into
   **Realtime Database** → **Rules**, and press **Publish**.

To undo: set `REQUIRE_SIGN_IN = false` and restore the previous rules from the
Rules tab's history.
