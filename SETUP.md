# Getting Planner onto your iPhone

Two parts: you set up Supabase (about 10 minutes), then the app goes online on Netlify.
Both are free.

## Part 1: Supabase (you do this)

1. Go to **supabase.com**, sign up, and click **New project**.
   - Name: `planner`
   - Region: **London** (closest to you)
   - Database password: make one up and keep it somewhere safe
2. When the project is ready, open **SQL Editor** (left menu) > **New query**.
   Open `supabase/schema.sql` from this folder, copy all of it, paste it in, and click **Run**.
   It should say "Success. No rows returned".
3. Open **Authentication** > **Sign In / Providers** > **Email**.
   Turn **Confirm email** OFF and save. (It's just you, and this avoids an email link that opens in the wrong place on iPhone.)
4. Open **Project Settings** > **API Keys** (or **Data API**) and copy three things into the
   `.env.local` file in this folder:

   ```
   NEXT_PUBLIC_SUPABASE_URL=      <- "Project URL", looks like https://abcd1234.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY= <- the "anon" / "publishable" key
   SUPABASE_SERVICE_ROLE_KEY=     <- the "service_role" / "secret" key. Keep this one private.
   ```

   The push keys (VAPID) are already filled in. Don't paste any keys into the chat.

## Part 2: Online

The app is live at **https://davids-planner.vercel.app** (moved from Netlify on 11 Oct 2026 after the
Netlify free credits ran out). Code is on GitHub at github.com/ayodavid04/calender. The Supabase cron
job `planner-reminders` calls https://davids-planner.vercel.app/api/cron/reminders every minute.

1. Once Supabase is connected, Claude adds its keys to Vercel and redeploys.
2. On your iPhone, open that link in **Safari**.
3. Tap **Create your account** and make your login.
4. Back in Supabase: **Authentication** > **Sign In / Providers**, turn OFF
   **Allow new users to sign up**. Now nobody else can make an account.
5. In Safari tap **Share** > **Add to Home Screen** > **Add**.
6. Open Planner from the **home screen icon** (not Safari), sign in, go to **Settings** >
   **Turn on notifications** > **Allow**, then tap **Send a test**.

Your laptop: open the same link and sign in. Both stay in sync.

## How reminders work

Every minute, a small job on Netlify (`netlify/functions/send-reminders.mts`) looks at your tasks and
sends whatever is due: 1 hour, 30, 15 and 5 minutes before (change these in Settings, or per task),
and "Did you do it?" when a flexible task ends, asked again up to 3 times. Tapping it opens the app on
the Done / Not done / Won't do screen.
