import { CfnOutput, CliCredentialsStackSynthesizer, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import { HostedZone } from 'aws-cdk-lib/aws-route53';
import type { Construct } from 'constructs';

/**
 * CloudFront only accepts ACM certificates from us-east-1, so this single resource lives there.
 * scripts/deploy.sh synthesizes this stack and deploys it with `aws cloudformation deploy` (template
 * inline, ~1 KB), so no CDK bootstrap (no S3 bucket, roles or Lambda) is needed in us-east-1.
 * DNS validation records are written into the Route 53 zone automatically. Validation only
 * completes once Namecheap points at the Route 53 nameservers.
 */
export class CertStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { domain: string; hostedZoneId: string }) {
    super(scope, id, { ...props, synthesizer: new CliCredentialsStackSynthesizer() });
    const zone = HostedZone.fromHostedZoneAttributes(this, 'Zone', { hostedZoneId: props.hostedZoneId, zoneName: props.domain });
    const cert = new Certificate(this, 'SiteCert', {
      domainName: props.domain,
      subjectAlternativeNames: [`www.${props.domain}`, `organizer.${props.domain}`, `admin.${props.domain}`],
      validation: CertificateValidation.fromDns(zone),
    });
    // Changing the hostnames replaces the certificate. Retain the old one so CloudFormation never tries to
    // delete a certificate CloudFront is still using; unused certificates are free and can be removed later.
    cert.applyRemovalPolicy(RemovalPolicy.RETAIN);
    new CfnOutput(this, 'CertificateArn', { value: cert.certificateArn });
  }
}
