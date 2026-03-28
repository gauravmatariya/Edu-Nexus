require('dotenv').config();

const clientId = process.env.GOOGLE_CLIENT_ID || '';
const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';

console.log('--- ENV VAR DEBUG ---');
console.log(`GOOGLE_CLIENT_ID length: ${clientId.length}`);
console.log(`GOOGLE_CLIENT_ID first 5: ${clientId.substring(0, 5)}`);
console.log(`GOOGLE_CLIENT_ID last 5: ${clientId.substring(clientId.length - 5)}`);
console.log(`GOOGLE_CLIENT_ID contains spaces: ${clientId.includes(' ')}`);

console.log(`GOOGLE_CLIENT_SECRET length: ${clientSecret.length}`);
console.log(`GOOGLE_CLIENT_SECRET first 5: ${clientSecret.substring(0, 5)}`);
console.log('---------------------');
