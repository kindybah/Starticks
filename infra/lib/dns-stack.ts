import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { MxRecord, PublicHostedZone, TxtRecord } from 'aws-cdk-lib/aws-route53';
import type { Construct } from 'constructs';

/**
 * Step 1 of the Namecheap → Route 53 move: creates the public hosted zone, plus the records that
 * were live at Namecheap so nothing breaks at cutover.
 *
 * Namecheap email forwarding (checked via the "DNS check" workflow on 2026-11-29): MX → eforward1-5 and
 * the matching SPF TXT. Copied as-is so any @starticks.com forwarding keeps working after the switch.
 * The parking-page A/CNAME records are intentionally NOT copied; CloudFront replaces them.
 *
 * After deploying, copy the four NameServers output values into
 * Namecheap → Domain List → Manage → Nameservers → "Custom DNS".
 */
export class DnsStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { domain: string }) {
    super(scope, id, props);
    const zone = new PublicHostedZone(this, 'Zone', { zoneName: props.domain, comment: 'Starticks (managed by CDK)' });
    // Keep the zone even if the stack is deleted: recreating it would issue new nameservers.
    zone.applyRemovalPolicy(RemovalPolicy.RETAIN);

    new MxRecord(this, 'NamecheapEmailForwardingMx', {
      zone,
      ttl: Duration.minutes(30),
      values: [
        { priority: 10, hostName: 'eforward1.registrar-servers.com' },
        { priority: 10, hostName: 'eforward2.registrar-servers.com' },
        { priority: 10, hostName: 'eforward3.registrar-servers.com' },
        { priority: 15, hostName: 'eforward4.registrar-servers.com' },
        { priority: 20, hostName: 'eforward5.registrar-servers.com' },
      ],
    });
    new TxtRecord(this, 'NamecheapEmailForwardingSpf', {
      zone,
      ttl: Duration.minutes(30),
      values: ['v=spf1 include:spf.efwd.registrar-servers.com ~all'],
    });

    new CfnOutput(this, 'HostedZoneId', { value: zone.hostedZoneId });
    new CfnOutput(this, 'NameServers', { value: Fn.join(',', zone.hostedZoneNameServers!) });
  }
}
