#!/usr/bin/env node
import { App } from 'aws-cdk-lib';
import { AppStack } from '../lib/app-stack';
import { CertStack } from '../lib/cert-stack';
import { DnsStack } from '../lib/dns-stack';
import { GithubDeployStack } from '../lib/github-stack';

/**
 * Context (pass with -c key=value; scripts/deploy.sh does this for you):
 *   domain          apex domain, e.g. starticks.com            (optional: omit to use *.cloudfront.net URLs)
 *   hostedZoneId    from the Starticks-Dns stack output        (required with domain, for Cert and App)
 *   certificateArn  from the Starticks-Cert stack output       (required with domain, for App)
 *   githubRepo      owner/name allowed to deploy via OIDC       (Starticks-GithubDeploy only)
 *
 * Everything Regional lives in the project's selected Region (CDK_DEFAULT_REGION / AWS_REGION).
 * Only the CloudFront certificate is created in us-east-1, because CloudFront requires that.
 */
const app = new App();
const ctx = (k: string): string | undefined => app.node.tryGetContext(k) || undefined;

const account = process.env.CDK_DEFAULT_ACCOUNT;
const region = process.env.CDK_DEFAULT_REGION ?? process.env.AWS_REGION;
if (!region) throw new Error('Set AWS_REGION to your project’s selected Region');
if (region === 'us-east-1' && process.env.STARTICKS_ALLOW_US_EAST_1 !== '1') {
  // Guard: a project whose selected Region *is* us-east-1 can opt in explicitly.
  console.warn('Note: AWS_REGION is us-east-1. Make sure that is your project’s selected Region.');
}

const domain = ctx('domain');
const hostedZoneId = ctx('hostedZoneId');
const certificateArn = ctx('certificateArn');
const tags = { project: 'starticks' };

if (domain) {
  new DnsStack(app, 'Starticks-Dns', { env: { account, region }, domain, tags });
  if (hostedZoneId) {
    new CertStack(app, 'Starticks-Cert', { env: { account, region: 'us-east-1' }, domain, hostedZoneId, tags });
  }
}

new AppStack(app, 'Starticks-App', {
  env: { account, region },
  tags,
  domain: domain && hostedZoneId && certificateArn ? { name: domain, hostedZoneId, certificateArn } : undefined,
});

const githubRepo = ctx('githubRepo');
if (githubRepo) new GithubDeployStack(app, 'Starticks-GithubDeploy', { env: { account, region }, githubRepo, tags });
