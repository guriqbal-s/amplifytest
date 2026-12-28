# Deploy AmpAtlas on AWS Amplify

App on **AWS Amplify**, data in **Amazon RDS for PostgreSQL** (PostGIS), sign-in with **Amazon Cognito**.
Create everything in one region; the examples use `ap-south-1` (Mumbai).

You need Node.js 24 and a current AWS CLI v2 (`aws amplifygen3 help` must work), signed in with `aws login`
or `aws sso login`. Replace every `<…>` value. The commands are written for Bash (Git Bash on Windows).

## 1. Cognito (sign-in)

```bash
aws cognito-idp create-user-pool --region ap-south-1 --pool-name ampatlas \
  --username-attributes email --auto-verified-attributes email \
  --username-configuration CaseSensitive=false \
  --policies 'PasswordPolicy={MinimumLength=8,RequireUppercase=false,RequireLowercase=false,RequireNumbers=false,RequireSymbols=false}' \
  --account-recovery-setting 'RecoveryMechanisms=[{Priority=1,Name=verified_email}]' \
  --query UserPool.Id --output text

aws cognito-idp create-user-pool-client --region ap-south-1 --user-pool-id <pool id> --client-name ampatlas-web \
  --no-generate-secret --prevent-user-existence-errors ENABLED --enable-token-revocation \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH \
  --refresh-token-validity 30 --token-validity-units RefreshToken=days \
  --query UserPoolClient.ClientId --output text
```

These two ids become `NEXT_PUBLIC_COGNITO_USER_POOL_ID` and `NEXT_PUBLIC_COGNITO_CLIENT_ID`. If you use the
console instead: no client secret, no MFA, and leave refresh token rotation off, because the app doesn't support them.

Cognito's built-in email sender has a low daily limit, which is fine for testing. Before launch, connect Amazon SES
to the user pool (Cognito → your pool → Authentication methods → Email).

## 2. RDS (database)

RDS → Create database → **PostgreSQL**. Set an initial database name of `ampatlas` and a long random password.
Then choose how Amplify will reach it:

| | Private (recommended) | Public |
|---|---|---|
| Public access | No | Yes |
| Amplify connects through | A network connector into your VPC | The internet, always over verified TLS |
| Security group, port 5432 | Only from the connector's security group | From anywhere, since Amplify's addresses aren't fixed |
| Extra cost | NAT gateway (hourly + data) | None |
| Risk | Lowest | Anyone can try to log in; only the password protects it |

The app also calls public services (Open Charge Map, geocoding, Cognito). With a connector attached, **all** outbound
traffic goes through your VPC, so the connector's subnets need a `0.0.0.0/0` route to a **NAT gateway**. An internet
gateway route is not enough.

### Create the tables

Your computer must be able to reach the database: use a bastion/VPN for a private one, or allow your own IP for a
public one. In `.env.local`:

```
DATABASE_URL=postgres://<user>:<password>@<endpoint>:5432/ampatlas
```

URL-encode special characters in the password (`@` → `%40`). If you tunnel through `localhost`, the app
connects without TLS, which RDS refuses by default; use a VPN or run the commands on the bastion itself.

```bash
npm install
npm run db:setup      # tables + PostGIS; safe to repeat
npm run seed:india    # stations: data/india/*.csv, plus Open Charge Map if OCM_API_KEY is set
```

The master user can enable PostGIS. For day-to-day use, create a separate login with only the rights the app needs:

```sql
create role ampatlas_app login password '<another long password>';
grant usage on schema public to ampatlas_app;
grant select, insert, update, delete on all tables in schema public to ampatlas_app;
```

## 3. Network connector (private database only)

Follow [Connect your app to private resources](https://docs.aws.amazon.com/amplify/latest/userguide/customize-your-app-vpc.html)
to create the operator role, then:

```bash
aws amplifygen3 network create --name ampatlas-vpc \
  --subnet <private subnet 1> --subnet <private subnet 2> \
  --security-group <connector security group> --operator-role-arn <operator role arn> --watch
```

## 4. The Amplify app

`amplify.jsonc` holds the build settings. The first deploy creates the app:

```bash
aws amplifygen3 deploy --env production
```

It starts on demo data, because nothing is configured yet. Now connect the database. Put
`PGPASSWORD=<app password>` in a file named `.env.secrets` (git ignores it):

```bash
aws amplifygen3 network connect --name ampatlas-vpc --env production          # private database only
aws amplifygen3 env edit --env production --role-permissions-mode full        # required for a custom integration
aws amplifygen3 integration connect custom --name ampatlas-db \
  --integ-env-var PGHOST=<endpoint> --integ-env-var PGPORT=5432 \
  --integ-env-var PGDATABASE=ampatlas --integ-env-var PGUSER=ampatlas_app \
  --integ-secret-env-var PGPASSWORD --integ-secret-env-file .env.secrets --env production
```

Full mode gives the app's server code everything its IAM role allows, and the default role is broad
(`PowerUserAccess`). AmpAtlas needs no AWS permissions, so for production
[give the environment its own minimal role](https://docs.aws.amazon.com/amplify/latest/userguide/add-IAM-roles.html).

Set the other values (`--secret` for private ones), then deploy again; changes only apply on a new deployment:

```bash
aws amplifygen3 var set NEXT_PUBLIC_COGNITO_USER_POOL_ID <pool id> --env production
aws amplifygen3 var set NEXT_PUBLIC_COGNITO_CLIENT_ID <client id> --env production
aws amplifygen3 var set SITE_URL https://<your domain> --env production
aws amplifygen3 var set REPORT_SALT <random string> --env production --secret
# … and whatever else you use from .env.example: OCM_API_KEY, CLOUDINARY_*, RESEND_API_KEY, MAIL_FROM …
aws amplifygen3 deploy --env production
```

To deploy on every push, connect the GitHub repository in the Amplify console.

## 5. Check it

1. `/api/health` returns `{"ok":true}`.
2. `/api/stations?bbox=77,28,78,29` lists `database` under `meta.sources`. If `degraded` is true, the server can't
   reach RDS: check the security group, the connector and the password.
3. Open the same URL with a different `bbox` and confirm the result changes. AWS doesn't document whether its CDN
   cache tells query strings apart, and this endpoint is cached for 30 seconds.
4. Create an account, enter the emailed code, save a station, and find it on a second device.
5. If you use email alerts: report a station offline that another account saved, and confirm the email arrives.
   Alerts are sent after the response, which AWS doesn't document for Amplify.
