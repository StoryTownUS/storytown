#!/usr/bin/env bash
# stop.sh — runs on the LAPTOP. Shows what is rented and PRINTS the command to stop it.
# It NEVER terminates anything itself: you copy/paste the printed command when you are sure.
#
#   ./stop.sh            list pods + disks, print the terminate command(s)
#
# Before terminating: ./connect.sh pull   (terminating deletes the pod's own disk — renders included).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=_pod-lib.sh
source "$HERE/_pod-lib.sh"
need prime; need jq

echo "=== Pods on your Prime Intellect account"
prime pods list
pods_json="$(prime pods list -o json)" || die "'prime pods list' failed."
count="$(jq -r '.pods | length' <<<"$pods_json")"

echo
echo "=== Persistent disks (these bill per GB per hour even with no pod running)"
prime disks list || echo "(could not list disks)"

echo
if [[ "$count" == "0" ]]; then
    echo "No pods running. Nothing is billing for GPU time."
else
    echo "=== To STOP billing, first pull results, then run the line for your pod yourself:"
    echo "    $HERE/connect.sh pull <pod-id>"
    jq -r '.pods[] | "    prime pods terminate \(.id)      # \(.name)  \(.gpu)  \(.status)"' <<<"$pods_json"
    echo
    echo "This script did NOT run it. Afterwards, check with: prime pods list   (should show 0)."
    echo "Then add the end time + cost to the cost log (see test-plan.md)."
fi
echo
echo "Disks are deleted separately (only if you no longer want the stored models): prime disks list / prime disks --help"
