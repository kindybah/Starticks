// Bundles the Lambda handler into a single ESM file (dist/lambda.mjs) that the CDK stack uploads.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/lambda.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: 'dist/lambda.mjs',
  minify: true,
  sourcemap: true,
  // Some AWS SDK internals still call require(); give ESM output a working one.
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
});
console.log('built dist/lambda.mjs');
