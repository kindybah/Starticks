import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { OpenIdConnectProvider, PolicyStatement, Role, WebIdentityPrincipal } from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';

/**
 * Lets GitHub Actions deploy without long-lived AWS keys (OIDC federation).
 * The role can only be assumed from the `main` branch of the given repo, and it can only
 * assume the CDK bootstrap roles in this account, plus the inline CloudFormation/ACM
 * calls the us-east-1 certificate stack needs (it is deployed with CLI credentials).
 */
export class GithubDeployStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { githubRepo: string }) {
    super(scope, id, props);
    const provider = new OpenIdConnectProvider(this, 'GithubOidc', {
      url: 'https://token.actions.githubusercontent.com',
      clientIds: ['sts.amazonaws.com'],
    });
    const role = new Role(this, 'DeployRole', {
      roleName: 'starticks-github-deploy',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.openIdConnectProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': `repo:${props.githubRepo}:ref:refs/heads/main`,
        },
      }),
    });
    role.addToPolicy(
      new PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*`],
      }),
    );
    role.addToPolicy(
      new PolicyStatement({
        actions: ['cloudformation:DescribeStacks', 'cloudformation:DescribeStackEvents', 'cloudformation:GetTemplate'],
        resources: ['*'],
      }),
    );
    // Starticks-Cert (us-east-1) is deployed with CLI credentials, so the role itself needs these.
    role.addToPolicy(
      new PolicyStatement({
        actions: [
          'cloudformation:CreateChangeSet',
          'cloudformation:ExecuteChangeSet',
          'cloudformation:DescribeChangeSet',
          'cloudformation:DeleteChangeSet',
          'cloudformation:CreateStack',
          'cloudformation:UpdateStack',
        ],
        resources: [`arn:${this.partition}:cloudformation:us-east-1:${this.account}:stack/Starticks-Cert/*`],
      }),
    );
    role.addToPolicy(
      new PolicyStatement({
        actions: ['acm:RequestCertificate', 'acm:DescribeCertificate', 'acm:DeleteCertificate', 'acm:AddTagsToCertificate', 'acm:ListTagsForCertificate'],
        resources: ['*'],
      }),
    );
    role.addToPolicy(
      new PolicyStatement({ actions: ['route53:ChangeResourceRecordSets', 'route53:GetChange', 'route53:ListResourceRecordSets'], resources: ['*'] }),
    );
    new CfnOutput(this, 'DeployRoleArn', { value: role.roleArn });
  }
}
