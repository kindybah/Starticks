import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { handle, type LambdaEvent, type LambdaContext } from 'hono/aws-lambda';
import { createApp } from './app';
import { Tokens } from './auth';
import { S3Media } from './media';
import { DynamoStore } from './store/dynamo';

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

// Resolved once per cold start and reused across invocations.
const ready = (async () => {
  const sm = new SecretsManagerClient({});
  const secret = await sm.send(new GetSecretValueCommand({ SecretId: env('JWT_SECRET_ARN') }));
  const app = createApp({
    store: new DynamoStore(env('TABLE_NAME')),
    tokens: new Tokens(secret.SecretString!),
    media: new S3Media(env('MEDIA_BUCKET'), process.env.MEDIA_BASE_URL ?? ''),
  });
  return handle(app);
})();

export const handler = async (event: LambdaEvent, context: LambdaContext) => (await ready)(event, context);
