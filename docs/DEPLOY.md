# Deploying Starticks to AWS (starticks.com · eu-west-1)

Settings live in [`deploy.config`](../deploy.config): domain `starticks.com`, Region `eu-west-1` (Ireland).

Everything runs in **your project's selected Region**. Confirm it in **AWS Settings → View all projects →
Overview → Additional Info → Region**. The one exception is the TLS certificate, which CloudFront requires in `us-east-1`
(see [Region note](#region-note)).

## What gets created

| Stack | Region | Resources | Rough cost at low traffic |
| --- | --- | --- | --- |
| `Starticks-Dns` | project Region (Route 53 is global) | Public hosted zone | $0.50 / month |
| `Starticks-Cert` | `us-east-1` | 1 ACM certificate (apex, `www`, `organizer`) | free |
| `Starticks-App` | project Region | DynamoDB (on-demand, PITR), Lambda (arm64), HTTP API, 3 private S3 buckets, 2 CloudFront distributions + CloudFront Functions, Secrets Manager secret, Route 53 records | ~$0.40 / month (the secret), plus usage. Lambda, API Gateway, DynamoDB and CloudFront all have free-tier allowances |

Data is kept safe by default. The DynamoDB table has deletion protection and point-in-time recovery. The table,
media bucket and hosted zone are **retained** even if a stack is deleted.

## Prerequisites (on your computer)

- Node 22, pnpm 10 (`corepack enable`), AWS CLI v2
- AWS credentials for your project in the terminal, e.g. `aws configure sso` or `aws login`. Check with `aws sts get-caller-identity`.
- Check your plan: `aws freetier get-account-plan-state`. If something is refused, check the supported-services list for your plan.

## 1. Move DNS from Namecheap to Route 53

```bash
scripts/deploy.sh
```

The first run builds and tests everything, bootstraps CDK in your Region, and creates the hosted zone. It then **stops** and
prints four nameservers (like `ns-123.awsdns-45.com`).

**First, write down your existing records:** Namecheap → Domain List → starticks.com → Manage → **Advanced DNS**.
Anything besides Namecheap's default parking records (especially **MX** and **TXT** records for email, or verification records for Google/Stripe)
must be added to the new Route 53 zone (AWS Console → Route 53 → Hosted zones → starticks.com → Create record) before you switch.

Then in **Namecheap → Domain List → starticks.com → Manage → Nameservers**, choose **Custom DNS** and enter the four values.
Save with the green ✓.

> ⚠️ **Email on this domain?** If you use Namecheap email forwarding, Google Workspace, Zoho and so on, recreate those MX and TXT
> records in Route 53 **before** switching nameservers. Otherwise mail stops. The domain stays registered at Namecheap.
> Only DNS moves to AWS.

Propagation is usually under an hour and can take up to 48 hours.

## 2. Certificate and app

Run the **same command again**. It checks a public resolver to confirm the nameservers now point at Route 53, then:

1. requests the certificate in `us-east-1`, validated automatically through Route 53 DNS (a few minutes)
2. deploys the app and points `starticks.com`, `www.starticks.com` (redirects to the apex) and `organizer.starticks.com` at CloudFront

You end up with:

- Customer app: `https://starticks.com`
- Organizer app: `https://organizer.starticks.com`
- API: `https://starticks.com/api/...`, also served same-origin on the organizer host

### Trying it before DNS moves

`scripts/deploy.sh --no-domain` deploys the app on `*.cloudfront.net` URLs. Adding the domain later
updates the same stack in place.

## 3. Deploys from GitHub (optional, no stored AWS keys)

```bash
pnpm --filter @starticks/infra exec cdk deploy Starticks-GithubDeploy -c githubRepo=kindybah/starticks
```

In the GitHub repo, go to **Settings → Environments → `production`** and add the variable `AWS_DEPLOY_ROLE_ARN` (the stack output). Then run the **Deploy** workflow. The role trusts only the `main` branch of that repo.

## Region note

The CloudFront certificate must be in `us-east-1`. Your project guidance only explicitly lists WAF and CloudWatch Logs as allowed there,
and I couldn't confirm ACM against the managed SCP from the build sandbox. If `Starticks-Cert` fails with *AccessDenied*, the app
still works on its `*.cloudfront.net` URLs (deploy without `--domain`). Check the
[project SCP documentation](https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html), or activate
advanced features in AWS Settings. Nothing else is created in `us-east-1`: the certificate stack uses CLI credentials, so there is no
CDK bootstrap bucket or Lambda there.

## Before taking real money

- **Payments are simulated.** Orders are marked paid immediately. Add Stripe (PaymentIntents + a webhook that confirms the order)
  before selling paid tickets. Free events work as-is.
- **Email:** there are no order-confirmation emails yet. Amazon SES in your Region is the natural fit, and it needs domain verification in Route 53.
- **Budgets:** set a budget alarm in **Billing and Cost Management**, and check any spend limit in **AWS Settings → Billing**.
  If the API suddenly returns Access Denied, a paused spend limit is the first thing to check.
- **WAF:** optional. A CloudFront WAF lives in `us-east-1` (explicitly allowed) and adds about $5+/month.

## Clean up

`cdk destroy Starticks-App Starticks-Cert Starticks-Dns` removes compute and sites. The table, media bucket and hosted zone are
retained on purpose. Delete them in the console if you really want everything gone. Point Namecheap back to "Namecheap BasicDNS" first.
