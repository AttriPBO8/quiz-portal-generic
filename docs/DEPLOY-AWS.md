# Going live on AWS

The app runs on **AWS Amplify Hosting** (connected to GitHub, rebuilds on every change to `main`) with an **Amazon RDS for PostgreSQL** database and a private **S3 bucket** for question pictures, sound and video. No servers or Docker to look after.

These steps set up **one customer**. Repeat them for each new customer, with their own database, bucket and Amplify app (see [SAAS.md](SAAS.md)).

Expected cost per customer at this size, after the AWS free tier: roughly USD 20–30 a month (smallest RDS database plus Amplify usage; S3 for a few hundred MB of media is cents). This is an estimate; check it with the [AWS Pricing Calculator](https://calculator.aws/) for your region.

The AWS console changes its wording from time to time. If a button below has moved, the setting will be nearby with a similar name.

## 1. Create the database (about 15 minutes, mostly waiting)

1. Sign in to the AWS console and pick the region closest to your users (for India, **Asia Pacific (Mumbai) ap-south-1**; for Canada, **Canada (Central) ca-central-1**). Use the same region throughout.
2. Open **RDS** > **Create database**.
3. Choose **Standard create**, engine **PostgreSQL**, version **17**.
4. Template: **Free tier** (or **Production** later for automatic standby).
   Under **Additional configuration**, tick **Enable deletion protection**, so nobody can delete the database without first switching this off.
5. Settings:
   - DB instance identifier: `quiz-portal-db`
   - Master username: `postgres`
   - Choose **Self managed** and enter a long password with letters and numbers only (avoid `@ : / ? #`). Save it in a password manager.
6. Instance: **db.t4g.micro**. Storage: **20 GB gp3**, untick storage autoscaling if you want a fixed bill.
7. Connectivity:
   - Public access: **Yes**. (Amplify runs outside your private network, so it needs to reach the database over the internet. The connection is encrypted and protected by the password.)
   - VPC security group: **Create new**, name `quiz-portal-db`.
8. Expand **Additional configuration**: Initial database name `quizportal`. Backup retention: **14 days** (backup storage up to the database's size costs nothing extra). Tick **Enable deletion protection** if you haven't already.
9. Click **Create database** and wait until the status is **Available**.
10. Open the database, go to **Connectivity & security**, copy the **Endpoint**.
11. Click the security group `quiz-portal-db` > **Edit inbound rules** > **Add rule**: Type **PostgreSQL**, Source **Anywhere-IPv4**. Save.

The owner's database address (keep it private; it is only used to apply database changes during each build) is:
```
postgresql://postgres:YOUR_DB_PASSWORD@YOUR_ENDPOINT:5432/quizportal?sslmode=require
```

## 1b. Give the app its own limited database user (10 minutes)

The database is reachable from the internet, so the running app should not use the all-powerful `postgres` user. If the app's address ever leaked, a limited user can only read and write the app's rows: it cannot drop tables or create users.

1. Run `npm run setup -- --print` on your laptop and copy the **password for the app's own database user** it prints.
2. In pgAdmin, connect to the RDS database as `postgres` (see the DB health-check guide), open `db/create-app-user.sql` from this project, replace `CHANGE_ME_LONG_RANDOM_PASSWORD` with that password, and run the whole file once. The last query should list the app's tables.
3. The app's database address is then:
```
postgresql://quiz_app:THE_APP_PASSWORD@YOUR_ENDPOINT:5432/quizportal?sslmode=require&connection_limit=2&pool_timeout=20
```
`connection_limit=2` keeps each copy of the app to two connections, so the smallest database is not overwhelmed when many copies start at once; `pool_timeout=20` makes a busy moment wait briefly instead of failing.

Do this after the first deployment in step 3 (the tables must exist first). Until then, use the owner's address for both settings below.
## 2. Make the secrets

On your laptop, in the project folder, run:
```
npm run setup -- --print
```
It prints a new `SESSION_SECRET` (use it for AWS, not the one in your local `.env`) and a password for the app's database user (step 1b).

There is no shared starting password for quiz-takers. Each user an admin adds gets their own random starting password, shown to the admin once. It stops working after 7 days if unused (change with `STARTING_PASSWORD_DAYS`), and the user must choose their own at first sign-in.

## 2b. Create the media bucket (5 minutes)

Question pictures, sound clips and videos are kept here. The bucket stays private: the app checks who is asking, then gives the browser a link that works for 10 minutes.

1. Open **S3** > **Create bucket**, in the same region as the database.
2. Bucket name: something unique such as `acme-quiz-media-2026` (lower case, no dots).
3. Keep **Block all public access** ticked, and keep the default encryption.
4. **Create bucket**.
5. Give the app permission to use the bucket. Open **IAM** > **Roles** > **Create role** > **Custom trust policy**, and paste:
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Principal": { "Service": "amplify.amazonaws.com" }, "Action": "sts:AssumeRole" }] }
   ```
   Skip the permissions page, name the role `quiz-portal-media`, and create it. Open the role > **Add permissions** > **Create inline policy** > **JSON**, and paste (with your bucket name):
   ```json
   { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::YOUR-BUCKET-NAME/media/*" }] }
   ```
   You attach this role to the Amplify app in step 3. No access keys are needed or stored.

## 3. Connect Amplify to GitHub

1. Open **AWS Amplify** > **Create new app** > **GitHub** > **Next**, and allow access to the `quiz-portal-generic` repository.
2. Choose the repository and the branch **main**.
3. Amplify finds `amplify.yml` in the project; keep its build settings.
4. Open **Advanced settings** > **Environment variables** and add:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | the app's database address from step 1b (the owner's address until you've done 1b) |
| `MIGRATE_DATABASE_URL` | the owner's database address from step 1. Used only by the build to apply database changes; the running app never sees it |
| `SESSION_SECRET` | from step 2 |
| `MEDIA_BUCKET` | the bucket name from step 2b |
| `MEDIA_BUCKET_REGION` | the bucket's region, e.g. `ap-south-1` |
| `NEXT_PUBLIC_PORTAL_NAME` | the name in the header, e.g. `Acme Training Portal` |
| `NEXT_PUBLIC_TIME_ZONE` | the customer's time zone, e.g. `America/Toronto` or `Asia/Kolkata` |
| `NEXT_PUBLIC_GROUP_LABEL` | optional: what they call a group, e.g. `Department` (default `Group`) |
| `DEFAULT_COUNTRY_CODE` | optional: country code users may leave off their phone number, e.g. `1` or `91` |
| `CERTIFICATE_ORGANIZATION`, `CERTIFICATE_PLACE` | optional: printed on certificates |
| `APP_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FACEBOOK_CLIENT_ID`, `FACEBOOK_CLIENT_SECRET` | optional: "Continue with Google / Facebook". See [SOCIAL-LOGIN.md](SOCIAL-LOGIN.md) |

5. **Save and deploy**. The first build takes about 5 minutes. It also creates the database tables.
6. When it finishes, Amplify shows the app's address (ending in `amplifyapp.com`).
7. Attach the media role: Amplify > your app > **App settings** > **IAM roles** > **Compute role** > **Edit**, choose `quiz-portal-media`, save, then **Redeploy this version** once.
8. Now do step 1b (the tables exist after the first build), change `DATABASE_URL` to the app's own database address, and **Redeploy this version**. Sign in once to check it works.

## 4. Create the first Super Admin

On your laptop, in VS Code's terminal (PowerShell), run with your real database address:
```
$env:DATABASE_URL="postgresql://postgres:YOUR_DB_PASSWORD@YOUR_ENDPOINT:5432/quizportal?sslmode=require"
npm run create-admin -- yourname "Your Name"
Remove-Item Env:DATABASE_URL
```
It prints a password. Sign in at `https://YOUR-APP-ADDRESS/admin/login` and change it from the account menu (top right).

## 5. Load real data

In the admin screens:
1. **Admins**: add your Local Admins.
2. **Media library**: upload the pictures, sound clips and videos your questions use.
3. **Question banks**: upload your questions JSON (a question's `media` field names a file from the library).
4. **Users**: add users one by one or upload your users CSV (with each user's Local Admin in the `local_admin` column).
5. **Quizzes**: create a quiz, set its dates, tick its Local Admins and assign it.

Then share the app address with quiz-takers. Hand each person their own starting password separately (from the one-time download after a users upload, or the box shown after **Add user**), and delete the downloaded file afterwards.

## 6. Your own web address (optional)

Amplify > your app > **Hosting** > **Custom domains** > **Add domain**. Amplify sets up the HTTPS certificate for you.

## 7. Firewall against attacks and floods of traffic (recommended)

The app already turns away oversized requests and slows down any single address that sends too many requests or sign-in attempts. One running copy of the app cannot stop a large attack from many addresses, though; AWS WAF does that before traffic reaches the app. AWS Shield Standard (basic network-level protection) is already on for every Amplify app at no cost.

1. Amplify > your app > **Hosting** > **Firewall** (AWS's guide: [Enabling AWS WAF for an Amplify application](https://docs.aws.amazon.com/amplify/latest/userguide/getting-started-using-waf.html)).
2. Turn on the **Amplify-recommended firewall protection**. It adds AWS's managed rules for common attacks (SQL injection, cross-site scripting, known bad inputs) and blocks addresses on Amazon's bad-reputation list.
3. If you add your own domain (step 6), also turn on **Restrict access to amplifyapp.com**, so the firewall cannot be bypassed through the default address.
4. Optional: add a **country** rule that allows only the customer's country **plus every country your admins sign in from** (for example India IN and Canada CA), and blocks the rest. Leaving out an admin's country locks that admin out. People using a VPN can get around a country rule, so it reduces attacks rather than stopping them all.

Between quiz cycles you can also close the quiz site to quiz-takers from the app itself: **Admin > Quiz site** (Super Admin), set the opening and closing dates. The admin site stays available for results and certificates.
5. Add a **rate-based rule** in the AWS WAF console (the web ACL Amplify created > **Add rules** > **Add my own rules** > **Rate-based rule**): limit **2000 requests per 5 minutes per IP address**, action **Block**. Keep it this high because a whole training centre can share one address.

**Cost:** Amplify charges $15 a month per app with a firewall ([pricing](https://docs.aws.amazon.com/amplify/latest/userguide/waf-pricing.html)), plus AWS WAF's own charges: $5 a month for the web ACL, $1 a month per rule, and $0.60 per million requests ([WAF pricing](https://aws.amazon.com/waf/pricing/)). For this app that is roughly $25 to $30 a month in total.

## 7b. Check the caller's address (5 minutes, after the first deployment)

The request limits, lockouts and every log line rely on the caller's real internet address. Check that nobody can fake it:

1. Sign in as Super Admin and open **Security log**. Near the top it shows *Your internet address, as the app sees it*. Compare it with your real address (search "what is my IP" in a browser). They should match.
2. In PowerShell on your laptop, send a request with a made-up address:
   ```
   curl.exe -H "X-Forwarded-For: 1.2.3.4" https://YOUR-APP-ADDRESS/
   ```
   Then in CloudWatch (step 8) find the newest `quiz-access` line. Its `ip` must be your real address, not `1.2.3.4`.
3. If step 1 shows an AWS address instead of yours, add the environment variable `TRUSTED_PROXY_HOPS` = `2`, redeploy and check again. If step 2 shows `1.2.3.4`, set `TRUSTED_PROXY_HOPS` back to `1`. If neither works, ask a developer to look at `src/lib/client-ip.ts`.

Repeat this check after AWS changes anything in front of the app (a firewall, a custom domain, a CDN).

## 8. Logs

The app writes four kinds of log. Each line is one JSON record with a `channel` field:

| Channel | What it holds |
| --- | --- |
| `quiz-access` | Every request to the quiz site: time, address, page, signed-in user |
| `admin-access` | The same for the admin site |
| `security` | Sign-ins (successful and failed), lockouts, password changes and resets, account changes, downloads, refused access and blocked requests |
| `db-changes` | Every insert, update and delete: which table and record, what changed, and who did it. Passwords and hashes are always hidden, phone numbers show only their last 4 digits, and emails only their first 2 letters |

On a laptop each channel goes to its own file in the `logs` folder, one per day (for example `logs/security-2026-10-29.log`). On AWS, Amplify sends them all to **CloudWatch Logs**. The security events are also saved in the database, so a Super Admin can read and download them under **Admin > Security log** without opening AWS.

**Reading a channel on AWS:** CloudWatch > **Logs Insights**, choose the log group whose name contains your Amplify app id, and run (change the channel name as needed):

```
fields @timestamp, @message
| filter channel = "security"
| sort @timestamp desc
| limit 200
```

Failed sign-ins in the last day: `filter channel = "security" and success = 0 | stats count() by label, ip`.

**Keeping costs down:** CloudWatch keeps logs forever by default. Open the app's log group > **Actions** > **Edit retention setting** and choose **6 months** (or what your organization requires). At this app's size, logs should cost a few dollars a month at most.

**Alerts (optional):** in the log group, **Metric filters** > **Create metric filter** with the pattern `{ $.channel = "security" && $.success IS FALSE }`, then add a CloudWatch alarm that emails you when, say, more than 50 failures happen in 5 minutes.

## Updating the app

Changes merged into `main` on GitHub deploy automatically. Watch progress in Amplify; if a build fails, the previous version stays live.

## Looking after it

- **Database safety:** keep the database's **Encryption** on (the default), keep automated backups on, and never share `DATABASE_URL`. Add `?sslmode=require` to the end of `DATABASE_URL` (or `&sslmode=require` if it already has a `?`) so the connection is always encrypted.
- **Backups:** RDS keeps daily backups for 7 days. To restore, RDS > your database > **Actions** > **Restore to point in time**.
- **Costs:** set a monthly budget alert in **Billing** > **Budgets**.
- **More traffic:** if many more than 500 people will take a quiz at the same moment, move the database to `db.t4g.small` (RDS > Modify) and consider **RDS Proxy**.
