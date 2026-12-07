import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , submissionPath, outputPath] = process.argv;
if (!submissionPath || !outputPath?.endsWith('.zip')) {
  throw new Error('Usage: node scripts/package-chatgpt-plugin.mjs <submission.json> <new-output.zip>');
}

const metadata = JSON.parse(await readFile(submissionPath, 'utf8'));
const source = new URL('../deploy/directory/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('plugin.json', source), 'utf8'));
const openai = manifest.extensions['com.openai'];

function httpsURL(key) {
  const url = typeof metadata[key] === 'string' ? URL.parse(metadata[key]) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password) {
    throw new Error(`${key} must be a public HTTPS URL.`);
  }
  return url;
}

const endpoint = httpsURL('mcpURL');
if (!endpoint.pathname.endsWith('/mcp') || endpoint.search || endpoint.hash) {
  throw new Error('mcpURL must be the deployed Alpic endpoint ending in /mcp.');
}
if (typeof metadata.developerName !== 'string' || !metadata.developerName.trim()) {
  throw new Error('Enter the verified publisher name as developerName.');
}
manifest.author = { name: metadata.developerName.trim() };
openai.interface.developerName = manifest.author.name;
for (const key of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
  openai.interface[key] = httpsURL(key).href;
}
openai.review.demo_recording_url = httpsURL('demoRecordingURL').href;
if (Array.isArray(metadata.countries) && metadata.countries.length) {
  openai.publication.countries = metadata.countries;
}

const mcp = {
  $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
  mcpServers: { [manifest.name]: { type: 'streamable-http', url: endpoint.href } },
};
const staging = await mkdtemp(resolve(tmpdir(), 'mcp-gp-plugin-'));
const output = resolve(outputPath);
try {
  await mkdir(resolve(staging, 'assets'));
  await Promise.all([
    writeFile(resolve(staging, 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n'),
    writeFile(resolve(staging, 'mcp.json'), JSON.stringify(mcp, null, 2) + '\n'),
    copyFile(fileURLToPath(new URL('logo.png', source)), resolve(staging, 'assets/logo.png')),
  ]);
  execFileSync('zip', ['-q', '-X', 'plugin.zip', 'plugin.json', 'mcp.json', 'assets/logo.png'], { cwd: staging });
  await writeFile(output, await readFile(resolve(staging, 'plugin.zip')), { flag: 'wx' });
  console.log(output);
} finally {
  await rm(staging, { recursive: true, force: true });
}
