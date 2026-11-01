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

## Part 3: Instagram and Facebook messages

DMs to Travinyx on Instagram and Facebook show up under **Messages** in the planner and buzz your phone.
To reply, tap **Open in Instagram** (or Messenger); what you send there shows up in the planner too.

**First, in the planner:** the database change in `supabase/schema.sql` (the Messages section) has to be run
once, and the new version deployed. Then on your iPhone, open Planner from the home screen icon >
**Settings** > **Turn on notifications** > **Send a test**. No phone is signed up for notifications right now.

**Then in Meta, one step at a time.** Never paste a token or secret into the chat; they only go into Vercel.

1. **Instagram:** make Travinyx a Professional account and link it to the Travinyx Facebook Page. Then in
   Instagram: Settings > Messages and story replies > Connected tools > turn on **Allow access to messages**.
2. **Business portfolio** (business.facebook.com > Settings > Accounts): check the Travinyx Page and the
   Instagram account are both in your Travinyx business portfolio.
3. **developers.facebook.com** > My Apps > **Create app**. Pick the Messenger use case ("engage with customers
   on Messenger") and add the Instagram messaging one; link it to the Travinyx business portfolio.
4. **Two values into Vercel** (davids-planner > Settings > Environment Variables, Production):
   - `META_VERIFY_TOKEN`: a long random phrase you make up (your password manager can make one).
   - `META_APP_SECRET`: in the Meta app, App settings > Basic > App secret > Show.
   Then the planner is redeployed so it can see them.
5. **Messenger webhook:** in the app's Messenger settings, Webhooks > Callback URL
   `https://davids-planner.vercel.app/api/meta/webhook`, Verify token = the phrase from step 4 > Verify and
   save. Tick the fields **messages** and **message_echoes** (echoes are what you send, so the planner knows
   you replied).
6. **Page token and subscription:** same screen, generate an access token for the Travinyx Page and put it in
   Vercel as `META_PAGE_TOKEN` (that's how the planner gets names). Add the Page subscription with
   **messages** and **message_echoes**.
7. **Instagram webhook:** in the Instagram messaging setup, connect the Travinyx Instagram account, use the
   same Callback URL and Verify token, and tick **messages** (Instagram sends your replies on that one too).
8. **Test:** press **Test** next to `messages`. Within seconds it's under Messages in the planner
   ("Instagram user" or "Messenger user") and your phone buzzes.
9. **A real DM:** while the app is in Development mode, Meta only passes on messages from people with a role
   on the app. To hear from everyone, App settings > Basic: Privacy policy URL `https://travinyx.com/privacy`,
   a category and an icon, then **Go live**. Send a DM from an account with no role on the app.
10. If step 9's DM never arrives: Meta's own pages disagree on whether your own Page needs Advanced Access
    (App Review, which needs Business Verification) for messages from the public. That's the next thing to
    apply for if so.

Names: Instagram names and @handles come through with the Page token. Messenger names need Meta's
"Business Asset User Profile Access" (App Review), so until then those show as "Messenger user"; Make client
lets you type the name.
