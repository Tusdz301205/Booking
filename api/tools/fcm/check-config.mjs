import fs from 'node:fs';
import path from 'node:path';

const missing = [];
const project = process.env.FCM_PROJECT_ID || '';
if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(project)) missing.push('FCM_PROJECT_ID');
const file = process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!file) missing.push('GOOGLE_APPLICATION_CREDENTIALS');
else {
  try {
    const value = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
    if (value.type !== 'service_account' || typeof value.private_key !== 'string' || !value.private_key.includes('PRIVATE KEY') || typeof value.client_email !== 'string') missing.push('valid service-account JSON');
    if (value.project_id !== project) missing.push('matching Firebase project IDs');
  } catch { missing.push('readable service-account JSON'); }
}
console.log(JSON.stringify({ enabled: process.env.PUSH_ENABLED === 'true', credentialsReady: missing.length === 0, missing, sent: false }));
if (missing.length) process.exitCode = 1;
