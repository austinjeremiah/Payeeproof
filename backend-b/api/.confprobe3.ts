import { registerConfidential, confidentialBalanceOf } from './src/services/confidential.js';
async function main() {
  const reg = await registerConfidential();
  console.log('alreadyRegistered:', reg.alreadyRegistered);
  if (reg.txHash) console.log('REGISTER TX:', reg.txHash, '| proof', reg.proofMs, 'ms');
  const b = await confidentialBalanceOf();
  console.log('registered now   :', b.registered);
}
main().catch(e => { console.error('ERR:', e.message?.slice(0,400)); process.exit(1); });
