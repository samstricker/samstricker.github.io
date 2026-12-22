# Firebase setup (free Spark plan)

1. https://console.firebase.google.com → Add project (no Analytics needed).
2. Build → **Firestore Database** → Create database → production mode → region (e.g. eur3).
3. Firestore → **Rules** → paste `firestore.rules` → Publish.
4. Build → **Authentication** → Get started → enable **Email/Password**.
   Then Settings → User actions → **untick "Enable create (sign-up)"**.
5. Authentication → Users → **Add user**: your email + a long password (add more users the same way).
6. Project settings (gear) → General → Your apps → **Web app (</>)** → register → copy `apiKey` and `projectId`
   into `FIREBASE` at the top of `assets/js/recipes.js`.
7. Project settings → Authorized domains: keep only your site domain (and localhost for testing).
   Google Cloud console → APIs & Services → Credentials → restrict the browser key to your site's referrer.

The passcode lives only inside Firebase Auth. The API key in the code is public by design and useless without it.
