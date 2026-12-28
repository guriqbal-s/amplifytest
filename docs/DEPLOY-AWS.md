# Deploy AmpAtlas on AWS Amplify (free plan)

App and database on **AWS Amplify** (Basic plan), sign-in with **Amazon Cognito**. Everything here is done in the
AWS console. Use the same region for both.

## What the free plan gives you

Limits as of December 2026; check [the pricing page](https://aws.amazon.com/amplify/pricing/) for changes.

- Amplify Basic, per month: 1 million requests, 100 GB of traffic, and 5 vCPU-hours of compute, builds included. Past a
  limit it pauses instead of charging.
- Database: about 1 GB of storage and 100 capacity-hours a month, which is at most 200 hours awake. It sleeps after
  5 idle minutes, so the first request after a break is slower. An uptime monitor on `/api/stations` would keep it
  awake and use up the month; monitor `/api/health` instead, which doesn't touch the database.
- The backend is **paused after 7 days without use**, or at a limit. Resume it yourself:
  `aws amplifygen3 backend resume`.
- Cognito: 10,000 monthly active users.

## 1. Amplify

1. Connect the GitHub repository and set the production branch. Build settings come from `amplify.jsonc`.
2. The app needs an Amplify **backend**, which contains the database. If the app has a `….backend.amplify.app`
   address, it has one. Otherwise: `aws amplifygen3 app edit --app <app name> --backend add`.

Each deployment applies new files in `migrations/` before it builds the site. If one fails, the deployment stops and the
previous version stays online. There's no database password: the server signs in with its own AWS role.

## 2. Cognito (sign-in)

1. **Cognito → Create user pool**: application type **Single-page application**, sign-in with **Email**, self-registration
   on, required attribute **email**, no return URL.
2. **App clients → your client → Edit**: tick **ALLOW_USER_PASSWORD_AUTH**, refresh token expiration **30 days**, refresh
   token rotation **off**.
3. **Password policy → Custom**: minimum 8, other rules unticked. **MFA**: off. The app has no MFA screens.

Cognito's built-in email sender has a low daily limit, which is fine for testing. Before launch, connect Amazon SES.

## 3. Environment variables

Amplify → your app → production → environment variables. **Deploy again** after changing any.

| Name | Value |
|---|---|
| `OCM_API_KEY` (secret) | Free key from [Open Charge Map](https://openchargemap.org/site/develop/api). **Without it the map has no stations.** |
| `NEXT_PUBLIC_COGNITO_USER_POOL_ID` | User pool ID, like `ap-south-1_AbC123` |
| `NEXT_PUBLIC_COGNITO_CLIENT_ID` | App client ID |
| `REPORT_SALT` (secret) | Any long random text |
| `SITE_URL` | `https://<your site address>` |

Others are optional: see `.env.example`. Don't set `DATABASE_URL`, or the app will use that instead of Amplify's database.

Also register the site's domain with [Stadia Maps](https://stadiamaps.com), or the map background may be blank.

## 4. Check it

Use the site's address, **not** the one with `.backend.` in it (that one is the API and answers 401).

1. `/api/health` returns `{"ok":true}`.
2. `/api/stations?bbox=77,28,78,29` lists `database` and `open-charge-map` under `meta.sources`, and `degraded` is false.
3. The same URL with a different `bbox` gives different stations. AWS doesn't document whether its cache tells query
   strings apart, and this endpoint is cached for 30 seconds.
4. Create an account with the emailed code, save a station, and find it on a second device.
5. If you use email alerts: report a station offline that another account saved, and confirm the email arrives. Alerts
   are sent after the response, which AWS doesn't document for Amplify.

## Using Amazon RDS instead

Set `DATABASE_URL=postgres://<user>:<password>@<endpoint>:5432/<database>` as a secret, and run `npm run db:setup` once
from a computer that can reach it, with the same line in `.env.local`. RDS isn't permanently free. For a database without
public access, first [connect the app to your VPC](https://docs.aws.amazon.com/amplify/latest/userguide/customize-your-app-vpc.html).
