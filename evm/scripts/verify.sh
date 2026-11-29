#!/usr/bin/env bash
# verify.sh - check CargoDeed on the testnet without our own scripts.
#
# Uses QoreChain's read-only `qore` CLI (the same tools as @qorechain/mcp):
# nothing is signed or sent. Every line can be repeated by hand.
#
#   pnpm verify [deed id]        default: deed 2 on CargoDeedLedger (the fUSD shipment)
set -euo pipefail
cd "$(dirname "$0")/.."

ID="${1:-2}"
LEDGER="${LEDGER_ADDRESS:-0x3D2f77E0EF5a3CCBF98e6BA5bF6E10AD3bF0fA88}"
HOUSE="${HOUSE_ADDRESS:-0x26390E0dbb2DAfB2dFBF39A495c1E7AbD03b4968}"
CARRIER=qor1u0ueuenejm0rflp4wtkk0u48vg37tex3xmjkf5
EXPORTER=qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh
BUYER=qor12med88m62z3fslxccaf3fj279kknsu3js7ep94
qore() { npx --no-install qore "$@" --network testnet; }

echo "== 1. Each party's post-quantum key (registered, ML-DSA-87, possession proven)"
for who in "carrier $CARRIER" "exporter $EXPORTER" "buyer $BUYER"; do
  set -- $who
  echo "-- $1"
  qore pq status "$2" | grep -E "registered|algorithm:|possession_proven"
done

echo
echo "== 2. Deed $ID on CargoDeedLedger $LEDGER: carrier, holder, surrendered"
qore read-contract --to "$LEDGER" --function "deeds(uint256)" --arg "$ID" \
  --returns address --returns address --returns bool | sed -n '/decoded:/,$p'

echo
echo "== 3. The bill of lading index: bill CDGH2611291225420 maps to deed 2, forever (a cloned bill is refused)"
qore read-contract --to "$LEDGER" --function "idByBl(string)" --arg "CDGH2611291225420" --returns uint256 | sed -n '/decoded:/,$p'
echo "   deeds issued on the Ledger so far:"
qore read-contract --to "$LEDGER" --function "deedCount()" --returns uint256 | sed -n '/decoded:/,$p'

echo
echo "== 4a. The settlement currency: fUSD (0x97143B77...)"
qore read-contract --to "$LEDGER" --function "payToken()" --returns address | sed -n '/decoded:/,$p'
echo "   the exporter's fUSD after the sale:"
qore read-contract --to 0x97143B771D34ddb9130b807b135Ae675A5a963CA --function "balanceOf(address)" --arg 0x4859803536e9A9B647d2B2228B1aAec0328cc9e7 --returns uint256 | sed -n '/decoded:/,$p'

echo
echo "== 4b. Payment still locked in each contract (0 when every offer is settled or refunded)"
for c in "$LEDGER" "$HOUSE"; do
  qore read-contract --to "$c" --function "totalLocked()" --returns uint256 | sed -n '/decoded:/,$p'
done

echo
echo "== 5. The Native registry store proposal (#55) is a hybrid-signed transaction (secp256k1 + ML-DSA-87)"
qore pq status EB24F724ECB9829797F2C93CF64C77C6797EDCF0F0EEBB36F366313A9F6ED7D0 | grep -E "tier:|tier_description|has_exactly_one_pqc_layer|checked"
