MOHAMED & SARA — WEDDING VOICE CHALLENGE

This project is plain HTML hosted on Vercel, with Supabase as the database and private audio storage.
The browser does NOT read Vercel environment variables directly. The included Vercel Function at
/api/supabase-config reads them securely on the server and returns only the public Supabase Project URL
and Publishable key needed by the browser client.

FILES
- index.html: the invitation and audio challenge.
- api/supabase-config.js: Vercel Function that reads the two Vercel environment variables.
- supabase_setup_voice_competition.sql: run once in Supabase SQL Editor.

SETUP IN SUPABASE
1. Open Supabase Dashboard > your project > SQL Editor.
2. Open supabase_setup_voice_competition.sql from this project and run the entire file.
3. In Supabase Project Settings > API Keys (or Connect), copy:
   - Project URL
   - Publishable key (starts with sb_publishable_ in the new key format; the legacy anon public key also works).
4. Do NOT use the Secret key or service_role key in this public invitation.

SETUP IN VERCEL
1. Open Vercel Dashboard > select the connected invitation project.
2. Open Settings > Environment Variables.
3. Add these exact names and values:

   SUPABASE_URL = [paste the Supabase Project URL]
   SUPABASE_PUBLISHABLE_KEY = [paste the Supabase Publishable key]

4. Select Production, Preview and Development (at minimum, select Production for the live invitation).
5. Save the variables.
6. Go to Deployments and redeploy the latest deployment, or push a new commit to GitHub.
   Environment variable changes apply only to new deployments.

GITHUB / PROJECT ROOT
Keep this structure in the repository root:
  index.html
  api/
    supabase-config.js
  supabase_setup_voice_competition.sql
  README_VERCEL_SUPABASE.txt

Do not move the api folder inside another folder. Vercel automatically deploys files inside the root api directory as Functions.

TEST THE CONNECTION
1. Open https://YOUR-VERCEL-DOMAIN/api/supabase-config in a browser.
2. A successful response should contain JSON fields named "url" and "publishableKey".
   Seeing the Publishable key in this response is expected; it is a public browser key.
   Never place a Supabase Secret/service_role key in this endpoint or in index.html.
3. Open the invitation on two devices, submit one test recording, and check the live ranking.
4. Check Supabase > Storage > wedding-audio. The original recordings must remain in the PRIVATE bucket.

IMPORTANT
- Adding variables to Vercel alone is not enough unless this Vercel Function is also deployed.
- This setup does not create a private couple dashboard. Admins can review private files through Supabase until a dashboard is built.
- The public leaderboard exposes only the name, duration, and approximate score. Audio stays private.
