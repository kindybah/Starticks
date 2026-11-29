import { CfnOutput, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { PublicHostedZone } from 'aws-cdk-lib/aws-route53';
import type { Construct } from 'constructs';

/**
 * Step 1 of the Namecheap → Route 53 move: creates the public hosted zone only.
 * After deploying, copy the four NameServers output values into
 * Namecheap → Domain List → Manage → Nameservers → "Custom DNS".
 */
export class DnsStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { domain: string }) {
    super(scope, id, props);
    const zone = new PublicHostedZone(this, 'Zone', { zoneName: props.domain, comment: 'Starticks (managed by CDK)' });
    // Keep the zone even if the stack is deleted: recreating it would issue new nameservers.
    zone.applyRemovalPolicy(RemovalPolicy.RETAIN);

    new CfnOutput(this, 'HostedZoneId', { value: zone.hostedZoneId });
    new CfnOutput(this, 'NameServers', { value: Fn.join(',', zone.hostedZoneNameServers!) });
  }
}
