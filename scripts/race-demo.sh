#!/usr/bin/env bash
# Race demo: fire simultaneous bookings and show which layer rejected them.
#
#   scripts/race-demo.sh technician [N]   Singapore, 1 technician + 1 bay. Anna and Ben send N requests each
#                                         for technician Sam at the same slot. Expect exactly 1 x 201.
#   scripts/race-demo.sh bay [N]          London, 3 oil technicians but only 2 bays. Anna->Alice, Ben->Bob,
#                                         Fleet Corp->Carol, N requests each, same slot. Expect exactly 2 x 201
#                                         (one per bay); the third technician's winner gets NO_SERVICE_BAY_AVAILABLE.
#
# Response codes are identical whichever layer said no, so the script reads slot_lock_contention_total
# (incremented only when the Redis Lua script refuses a lock) before and after the burst.
# Needs: a running stack with demo data (make start), bash, curl.
set -euo pipefail

API=${API:-http://localhost:3000}
MODE=${1:-technician}
N=${2:-25}

ANNA=60000000-0000-4000-8000-000000000001; ANNA_CAR=70000000-0000-4000-8000-000000000002
BEN=60000000-0000-4000-8000-000000000002;  BEN_CAR=70000000-0000-4000-8000-000000000001
FLEET=60000000-0000-4000-8000-000000000003; FLEET_VAN=70000000-0000-4000-8000-000000000003

case "$MODE" in
  technician)
    DEALERSHIP=10000000-0000-4000-8000-000000000002; TZ_NAME=Asia/Singapore
    SERVICE=30000000-0000-4000-8000-000000000003
    SAM=40000000-0000-4000-8000-000000000005
    # name customer vehicle technician
    PLAYERS="anna $ANNA $ANNA_CAR $SAM
ben $BEN $BEN_CAR $SAM"
    MIN_TECHS=1; MIN_BAYS=1; FILTER="&technicianId=$SAM"; EXPECTED_WINNERS=1 ;;
  bay)
    DEALERSHIP=10000000-0000-4000-8000-000000000001; TZ_NAME=Europe/London
    SERVICE=30000000-0000-4000-8000-000000000001
    PLAYERS="anna $ANNA $ANNA_CAR 40000000-0000-4000-8000-000000000001
ben $BEN $BEN_CAR 40000000-0000-4000-8000-000000000002
fleet $FLEET $FLEET_VAN 40000000-0000-4000-8000-000000000003"
    MIN_TECHS=3; MIN_BAYS=2; FILTER=""; EXPECTED_WINNERS=2 ;;
  *) echo "Usage: $0 technician|bay [requests-per-customer]"; exit 2 ;;
esac

token() {
  curl -sf -X POST "$API/auth/dev-token" -H 'Content-Type: application/json' \
    -d "{\"role\":\"customer\",\"subjectId\":\"$1\"}" | sed -E 's/.*"accessToken":"([^"]+)".*/\1/'
}

# Registers a brand-new vehicle (random VIN) for the customer, so earlier runs never cause VEHICLE_ALREADY_BOOKED.
new_vehicle() { # $1 token
  local vin; vin=$(LC_ALL=C tr -dc 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789' < /dev/urandom | head -c 17)
  curl -sf -X POST "$API/me/vehicles" -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
    -d "{\"vin\":\"$vin\",\"make\":\"Demo\",\"model\":\"Race\",\"modelYear\":2024}" | sed -E 's/^\{"id":"([^"]+)".*/\1/'
}

contention() { # $1 resource
  curl -sf "$API/metrics" | awk -v r="$1" '$0 ~ "^slot_lock_contention_total\\{resource=\"" r "\"\\}" {print $2; f=1} END {if (!f) print 0}'
}

# Prints the first slot offering at least $1 technicians and $2 free bays.
pick_slot() {
  tr '{' '\n' | awk -v mt="$1" -v mb="$2" '
    /^"startAt"/ { split($0, a, "\""); start = a[4]; techs = 0; next }
    /"fullName"/ { techs++ }
    /"availableBayCount"/ {
      match($0, /"availableBayCount":[0-9]+/); bays = substr($0, RSTART + 20, RLENGTH - 20) + 0
      if (start != "" && techs >= mt && bays >= mb) { print start; exit }
    }'
}

FIRST_TOKEN=$(token "$ANNA")
SLOT=""
for offset in $(seq 0 14); do
  day=$(TZ=$TZ_NAME date -d "+$offset day" +%F 2>/dev/null || TZ=$TZ_NAME date -v+"$offset"d +%F)
  SLOT=$(curl -sf "$API/dealerships/$DEALERSHIP/availability?serviceId=$SERVICE&date=$day$FILTER" \
    -H "Authorization: Bearer $FIRST_TOKEN" | pick_slot "$MIN_TECHS" "$MIN_BAYS" || true)
  [ -n "$SLOT" ] && break
done
[ -n "$SLOT" ] || { echo "No suitable slot found in the next 14 days"; exit 1; }

CFG=$(mktemp)
trap 'rm -f "$CFG"' EXIT
PLAYER_COUNT=$(echo "$PLAYERS" | wc -l | tr -d ' ')
TOTAL=$((N * PLAYER_COUNT))

# One curl process sends every request at once (--parallel), so they really overlap in time.
while read -r name customer _ technician; do
  tok=$(token "$customer")
  vehicle=$(new_vehicle "$tok")
  for i in $(seq 1 "$N"); do
    cat <<CFGEOF
url = "$API/appointments"
request = "POST"
header = "Authorization: Bearer $tok"
header = "Content-Type: application/json"
data = "{\"dealershipId\":\"$DEALERSHIP\",\"vehicleId\":\"$vehicle\",\"serviceId\":\"$SERVICE\",\"technicianId\":\"$technician\",\"startAt\":\"$SLOT\"}"
write-out = "\nRESULT $name-$i %{http_code}\n"
next
CFGEOF
  done
done <<< "$PLAYERS" | sed '$d' > "$CFG"   # drop the trailing "next"

TECH_BEFORE=$(contention technician); BAY_BEFORE=$(contention bay)
echo "[$MODE] slot $SLOT: firing $TOTAL simultaneous bookings ($PLAYER_COUNT customers x $N)..."
OUTPUT=$(curl -s --parallel --parallel-immediate --parallel-max 300 -K "$CFG")
TECH_AFTER=$(contention technician); BAY_AFTER=$(contention bay)

CREATED=$(echo "$OUTPUT" | grep -c '^RESULT .* 201$' || true)
WINNERS=$(echo "$OUTPUT" | awk '/^RESULT .* 201$/ {printf "%s ", $2}')
echo
echo "  201 Created: $CREATED  (${WINNERS:-none})"
echo "  Rejections by error code:"
echo "$OUTPUT" | grep -o '"code":"[A-Z_]*"' | cut -d'"' -f4 | sort | uniq -c | sed 's/^/    /'
echo "  Redis lock refusals during the burst (slot_lock_contention_total):"
echo "    technician: $(awk -v a="$TECH_AFTER" -v b="$TECH_BEFORE" 'BEGIN {print a - b}')"
echo "    bay       : $(awk -v a="$BAY_AFTER" -v b="$BAY_BEFORE" 'BEGIN {print a - b}')"
echo "  (Requests not refused by Redis were decided by PostgreSQL: re-check, advisory lock, exclusion constraint.)"
THROTTLED=$(echo "$OUTPUT" | grep -c '^RESULT .* 429$' || true)
if [ "$THROTTLED" -gt 0 ]; then
  echo "  Note: $THROTTLED request(s) were stopped by the per-customer rate limit (429) before any lock or query."
  echo "        To watch only the Redis and PostgreSQL layers: RATE_LIMIT_ENABLED=false make start"
fi

if [ "$CREATED" -eq "$EXPECTED_WINNERS" ]; then
  echo "OK: exactly $EXPECTED_WINNERS booking(s) won, as the resources allow."
else
  echo "FAILED: expected $EXPECTED_WINNERS winner(s)"; exit 1
fi
