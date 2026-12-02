import fs from 'node:fs';
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', JUP='JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', BONK='DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const out={at:new Date().toISOString(),jup:[],cg:[]};
for (const [m,a,s] of [[BONK,'100000000000',50],[JUP,'100000000',50],[JUP,'100000000',null],[BONK,'1',null],['11111111111111111111111111111111','1000',null]]) {
  await sleep(2200);
  const u=`https://api.jup.ag/swap/v2/order?inputMint=${m}&outputMint=${USDC}&amount=${a}`+(s!=null?`&slippageBps=${s}`:'');
  const r=await fetch(u); const j=await r.json().catch(()=>null);
  fs.writeFileSync(`artifacts/raw/jup2-${m.slice(0,4)}-${a}-${s}.json`, JSON.stringify({status:r.status,body:j},null,1));
  out.jup.push({m:m.slice(0,4),a,s,status:r.status,out:j?.outAmount,min:j?.otherAmountThreshold,slip:j?.slippageBps,router:j?.router,err:j?.error??j?.errorMessage,code:j?.errorCode});
}
for (const m of [USDC,JUP]) { await sleep(3000);
  const r=await fetch(`https://api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses=${m}&vs_currencies=usd&include_last_updated_at=true`);
  const j=await r.json().catch(()=>null); out.cg.push({m:m.slice(0,4),status:r.status,body:j}); }
console.log(JSON.stringify(out,null,1));
