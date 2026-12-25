#!/usr/bin/env bash
# Creates one Always Free Oracle Cloud VM for DoneLoop. Run it in Oracle Cloud Shell, which is already signed in.
# It only adds a VM called "doneloop". It never changes or deletes anything else, and stops if the VM exists.
set -euo pipefail
NAME=doneloop
KEY='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAII0/G0PhQSMgWlKFwYHQS50iBDQUT83ogDG6THG49Usj doneloop'
C=${COMPARTMENT:-${OCI_TENANCY:?Run this in Oracle Cloud Shell}}
say() { printf '\n%s\n' "$*"; }
address() { oci compute instance list-vnics --instance-id "$1" | jq -r '.data[0]."public-ip" // empty'; }

ALL=$(oci compute instance list -c "$C" --all); ALL=${ALL:-'{"data":[]}'}
alive() { jq -r "[.data[] | select(.\"lifecycle-state\" != \"TERMINATED\" and .\"lifecycle-state\" != \"TERMINATING\")]" <<<"$ALL"; }
OLD=$(alive | jq -r --arg n "$NAME" '[.[] | select(."display-name" == $n)][0].id // empty')
if [ -n "$OLD" ]; then say "It already exists. PUBLIC IP: $(address "$OLD")"; exit 0; fi

SUBNETS=$(oci network subnet list -c "$C" --all | jq -c '[.data[] | select(."prohibit-public-ip-on-vnic" == false and ."lifecycle-state" == "AVAILABLE")]')
SUBNETS=${SUBNETS:-[]}
if [ "$(jq length <<<"$SUBNETS")" -ne 1 ] && [ -z "${SUBNET:-}" ]; then
  say "Expected exactly one public subnet in this compartment. Found:"
  jq -r '.[] | "  \(."display-name")  \(.id)"' <<<"$SUBNETS"
  say "Nothing was created. Send this output back."; exit 1
fi
SUBNET=${SUBNET:-$(jq -r '.[0].id' <<<"$SUBNETS")}
ADS=$(oci iam availability-domain list -c "$C" | jq -r '.data[].name')

try() { # shape, launch options
  local shape=$1 image ad out; shift
  image=$(oci compute image list -c "$C" --operating-system 'Canonical Ubuntu' --operating-system-version 24.04 --shape "$shape" --sort-by TIMECREATED --sort-order DESC --all | jq -r '[.data[] | select(."display-name" | test("Minimal|GPU") | not)][0].id // empty')
  [ -n "$image" ] || { say "No Ubuntu 24.04 image for $shape."; return 1; }
  for ad in $ADS; do
    say "Trying $shape in $ad. This can take two minutes."
    if out=$(oci compute instance launch -c "$C" --availability-domain "$ad" --display-name "$NAME" --shape "$shape" "$@" --image-id "$image" --subnet-id "$SUBNET" --assign-public-ip true --ssh-authorized-keys-file "$KEYFILE" --wait-for-state RUNNING 2>"$LOG"); then
      ID=$(jq -r '.data.id' <<<"$out"); return 0
    fi
    grep -oE '"(code|message)": "[^"]*"' "$LOG" | head -2 || tail -3 "$LOG"
    # A request that was accepted but not confirmed must not lead to a second VM.
    if ! grep -qiE 'capacity|LimitExceeded|NotAuthorizedOrNotFound|QuotaExceeded' "$LOG"; then say "Stopped, because this is not a capacity problem. Send this output back."; exit 1; fi
  done
  return 1
}
KEYFILE=$(mktemp); LOG=$(mktemp); trap 'rm -f "$KEYFILE" "$LOG"' EXIT
echo "$KEY" >"$KEYFILE"
count() { alive | jq --arg s "$1" '[.[] | select(.shape == $s)] | length'; }

ID=
# Free limits: stay clear of them by never adding to machines that already use them.
if [ "$(count VM.Standard.A1.Flex)" -eq 0 ]; then try VM.Standard.A1.Flex --shape-config '{"ocpus":1,"memoryInGBs":6}' || true; fi
if [ -z "$ID" ] && [ "$(count VM.Standard.E2.1.Micro)" -lt 2 ]; then try VM.Standard.E2.1.Micro || true; fi
if [ -z "$ID" ]; then say "No free VM is available right now. Nothing was created."; exit 1; fi
say "Done. PUBLIC IP: $(address "$ID")"
