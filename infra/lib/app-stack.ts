import * as fs from 'node:fs';
import * as path from 'node:path';
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { HttpApi, HttpStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CfFunction,
  FunctionCode,
  FunctionEventType,
  HttpVersion,
  OriginRequestPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
  type BehaviorOptions,
} from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Architecture, Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { ARecord, AaaaRecord, HostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods, ObjectOwnership } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';

const ROOT = path.resolve(__dirname, '../..');

export interface AppStackProps extends StackProps {
  domain?: { name: string; hostedZoneId: string; certificateArn: string };
}

/**
 * Starticks runtime, all in the project's Region (CloudFront itself is global):
 *
 *   starticks.com / www  ─┐                         ┌─ /*        → S3 (customer SPA)
 *                         ├─ CloudFront (per site) ─┼─ /api/*    → HTTP API → Lambda → DynamoDB
 *   organizer.starticks  ─┘                         └─ /media/*  → S3 (uploaded images)
 *
 * Serving the API under /api on each site keeps everything same-origin: no CORS, one certificate.
 */
export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);
    const { domain } = props;

    // ---------------- Data ----------------
    // Classic (single-Region) table: no global-table/replication APIs involved.
    const table = new Table(this, 'Table', {
      partitionKey: { name: 'PK', type: AttributeType.STRING },
      sortKey: { name: 'SK', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    for (const n of ['GSI1', 'GSI2'])
      table.addGlobalSecondaryIndex({
        indexName: n,
        partitionKey: { name: `${n}PK`, type: AttributeType.STRING },
        sortKey: { name: `${n}SK`, type: AttributeType.STRING },
      });

    const jwtSecret = new Secret(this, 'JwtSecret', {
      description: 'Starticks session signing key',
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });

    const privateBucket = (name: string, extra: Partial<ConstructorParameters<typeof Bucket>[2]> = {}) =>
      new Bucket(this, name, {
        blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
        encryption: BucketEncryption.S3_MANAGED,
        enforceSSL: true,
        objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
        ...extra,
      });

    const media = privateBucket('Media', {
      removalPolicy: RemovalPolicy.RETAIN,
      cors: [
        {
          // Browsers POST uploads straight to S3 using a presigned policy (5 MB max, images only).
          allowedMethods: [HttpMethods.POST],
          allowedOrigins: domain ? [`https://organizer.${domain.name}`] : ['*'],
          allowedHeaders: ['*'],
          maxAge: 3000,
        },
      ],
    });

    // ---------------- API ----------------
    const fnLogs = new LogGroup(this, 'ApiLogs', { retention: RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY });
    const fn = new Function(this, 'ApiFn', {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      handler: 'lambda.handler',
      // Built by `pnpm --filter @starticks/api build` (scripts/deploy.sh runs it).
      code: Code.fromAsset(path.join(ROOT, 'apps/api/dist')),
      memorySize: 512,
      timeout: Duration.seconds(10),
      logGroup: fnLogs,
      environment: {
        TABLE_NAME: table.tableName,
        JWT_SECRET_ARN: jwtSecret.secretArn,
        MEDIA_BUCKET: media.bucketName,
        MEDIA_BASE_URL: domain ? `https://${domain.name}` : '',
        NODE_OPTIONS: '--enable-source-maps',
      },
    });
    table.grantReadWriteData(fn);
    jwtSecret.grantRead(fn);
    media.grantPut(fn); // needed to sign presigned POSTs for media/*

    const api = new HttpApi(this, 'HttpApi', {
      defaultIntegration: new HttpLambdaIntegration('ApiIntegration', fn),
      createDefaultStage: false,
    });
    new HttpStage(this, 'DefaultStage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      // Basic abuse protection; raise as traffic grows.
      throttle: { rateLimit: 50, burstLimit: 100 },
    });
    const apiOrigin = new HttpOrigin(`${api.apiId}.execute-api.${this.region}.amazonaws.com`);

    // ---------------- Sites ----------------
    const cert = domain ? Certificate.fromCertificateArn(this, 'Cert', domain.certificateArn) : undefined;
    const zone = domain ? HostedZone.fromHostedZoneAttributes(this, 'Zone', { hostedZoneId: domain.hostedZoneId, zoneName: domain.name }) : undefined;
    const mediaOrigin = S3BucketOrigin.withOriginAccessControl(media);

    const shared: Record<string, BehaviorOptions> = {
      '/api/*': {
        origin: apiOrigin,
        allowedMethods: AllowedMethods.ALLOW_ALL,
        cachePolicy: CachePolicy.CACHING_DISABLED,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
      },
      '/media/*': {
        origin: mediaOrigin,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
    };

    const site = (name: 'Web' | 'Organizer', app: 'web' | 'organizer', hosts: string[], redirectWww?: string) => {
      const bucket = privateBucket(`${name}Bucket`, { removalPolicy: RemovalPolicy.DESTROY, autoDeleteObjects: true });
      // CloudFront Function (not Lambda@Edge): SPA routing + optional www → apex redirect.
      const router = new CfFunction(this, `${name}Router`, {
        code: FunctionCode.fromInline(`
function handler(event) {
  var req = event.request;
  ${
    redirectWww
      ? `var host = req.headers.host && req.headers.host.value;
  if (host === 'www.${redirectWww}') {
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { location: { value: 'https://${redirectWww}' + req.uri } } };
  }`
      : ''
  }
  if (req.uri.indexOf('.') === -1) req.uri = '/index.html';
  return req;
}`),
      });
      const dist = new Distribution(this, `${name}Cdn`, {
        comment: `Starticks ${app}`,
        defaultRootObject: 'index.html',
        domainNames: cert ? hosts : undefined,
        certificate: cert,
        httpVersion: HttpVersion.HTTP2_AND_3,
        priceClass: PriceClass.PRICE_CLASS_100,
        defaultBehavior: {
          origin: S3BucketOrigin.withOriginAccessControl(bucket),
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
          compress: true,
          functionAssociations: [{ function: router, eventType: FunctionEventType.VIEWER_REQUEST }],
        },
        additionalBehaviors: shared,
      });

      const dir = path.join(ROOT, `apps/${app}/dist`);
      if (!fs.existsSync(path.join(dir, 'index.html')))
        throw new Error(`apps/${app}/dist is missing. Build first: pnpm build (scripts/deploy.sh does this).`);
      // Hashed assets: cache for a year. index.html: always revalidate so deploys show up immediately.
      const assets = new BucketDeployment(this, `${name}Assets`, {
        destinationBucket: bucket,
        sources: [Source.asset(dir, { exclude: ['index.html'] })],
        cacheControl: [CacheControl.fromString('public, max-age=31536000, immutable')],
        prune: false,
      });
      const index = new BucketDeployment(this, `${name}Index`, {
        destinationBucket: bucket,
        sources: [Source.data('index.html', fs.readFileSync(path.join(dir, 'index.html'), 'utf8'))],
        cacheControl: [CacheControl.fromString('no-cache')],
        prune: false,
        distribution: dist,
        distributionPaths: ['/index.html'],
      });
      index.node.addDependency(assets); // never publish an index.html whose assets aren't uploaded yet

      if (zone)
        for (const host of hosts) {
          const recordName = host === domain!.name ? undefined : host.replace(`.${domain!.name}`, '');
          const target = RecordTarget.fromAlias(new CloudFrontTarget(dist));
          new ARecord(this, `${name}A-${host}`, { zone, recordName, target });
          new AaaaRecord(this, `${name}AAAA-${host}`, { zone, recordName, target });
        }
      return dist;
    };

    const web = site('Web', 'web', domain ? [domain.name, `www.${domain.name}`] : [], domain?.name);
    const organizer = site('Organizer', 'organizer', domain ? [`organizer.${domain.name}`] : []);

    new CfnOutput(this, 'CustomerUrl', { value: domain ? `https://${domain.name}` : `https://${web.distributionDomainName}` });
    new CfnOutput(this, 'OrganizerUrl', { value: domain ? `https://organizer.${domain.name}` : `https://${organizer.distributionDomainName}` });
    new CfnOutput(this, 'TableName', { value: table.tableName });
    new CfnOutput(this, 'ApiLogGroup', { value: fnLogs.logGroupName });
  }
}
