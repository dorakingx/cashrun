#!/usr/bin/env bash
# Read-only health check of the submitted entry (demo, API, repo, video). Prints one JSON line.
# No keys used locally; the live price check goes through the deployed server (its own key).
set -u
DEMO=https://cashrun.vercel.app
JUP=JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN; USDC=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
code() { curl -s -o /dev/null -w "%{http_code}" --max-time 20 "$@"; }
page=$(code "$DEMO/")
sample=$(curl -s --max-time 30 -X POST "$DEMO/api/holdings" -H 'content-type: application/json' -d '{"mode":"sample","address":"x"}' | python3 -c "import json,sys;d=json.load(sys.stdin);print('ok' if d.get('snapshot',{}).get('holdings') else 'fail')" 2>/dev/null || echo fail)
live=$(curl -s --max-time 30 -X POST "$DEMO/api/prices" -H 'content-type: application/json' -d "{\"mode\":\"live\",\"mints\":[\"$JUP\",\"$USDC\"]}" | python3 -c "import json,sys;d=json.load(sys.stdin);p=d.get('prices',[]);print('ok-analyst' if p and all(x.get('usd') for x in p) and 'Analyst' in str(p[0].get('source')) else ('ok-keyless' if p and all(x.get('usd') for x in p) else 'fail'))" 2>/dev/null || echo fail)
repo=$(code https://github.com/dorakingx/cashrun)
video=$(code "https://www.youtube.com/oembed?url=https://youtu.be/D2NpHgKo63o&format=json")
ok=true; [ "$page" = 200 ] && [ "$sample" = ok ] && [ "${live#ok}" != "$live" ] && [ "$repo" = 200 ] && [ "$video" = 200 ] || ok=false
printf '{"at":"%s","ok":%s,"demo_page":%s,"sample_api":"%s","live_prices":"%s","repo":%s,"video_oembed":%s}\n' "$(date -u +%FT%TZ)" "$ok" "$page" "$sample" "$live" "$repo" "$video"
