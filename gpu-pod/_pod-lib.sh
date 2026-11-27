#!/usr/bin/env bash
# Shared helpers for the LAPTOP-side scripts (connect.sh, pull-results.sh, stop.sh).
# This file is "sourced", never run on its own. It only READS from Prime Intellect:
# it never creates, starts or terminates anything.

# The SSH key Prime Intellect puts on every pod (set once with `prime config set-ssh-key-path`).
PI_KEY="${PI_KEY:-$HOME/.ssh/primeintellect_ed25519}"
# Pods get recycled IPs, so keep their host keys in their own file instead of ~/.ssh/known_hosts.
PI_KNOWN_HOSTS="${PI_KNOWN_HOSTS:-$HOME/.ssh/known_hosts_primeintellect}"

die() { echo "ERROR: $*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "'$1' is not installed on this laptop."; }

# Pick the pod to talk to. If a pod id was given, use it. Otherwise: exactly one pod -> use it;
# zero -> stop (nothing is rented); several -> stop and ask for the id (never guess).
pick_pod_id() {
    local wanted="${1:-}"
    if [[ -n "$wanted" ]]; then echo "$wanted"; return; fi
    local json count
    json="$(prime pods list -o json)" || die "'prime pods list' failed (API key? network?)."
    count="$(jq -r '.pods | length' <<<"$json")"
    if [[ "$count" == "0" ]]; then
        die "No running pods on your Prime Intellect account. Nothing to connect to (and nothing is billing for GPU)."
    elif [[ "$count" != "1" ]]; then
        echo "You have $count pods running:" >&2
        jq -r '.pods[] | "  \(.id)  \(.name)  \(.gpu)  \(.status)"' <<<"$json" >&2
        die "Say which one: $0 <pod-id>"
    fi
    jq -r '.pods[0].id' <<<"$json"
}

# Fills the globals POD_STATUS_JSON, POD_USER_HOST and POD_SSH_PORT from `prime pods status`.
# Prime reports SSH as e.g. "root@203.0.113.7 -p 22" (or a comma list for multi-node pods: we take the first).
load_pod_ssh() {
    local pod_id="$1" ssh_field first
    POD_STATUS_JSON="$(prime pods status "$pod_id" -o json)" || die "'prime pods status $pod_id' failed."
    ssh_field="$(jq -r '.ssh // "N/A"' <<<"$POD_STATUS_JSON")"
    if [[ -z "$ssh_field" || "$ssh_field" == "N/A" || "$ssh_field" == "null" ]]; then
        die "Pod $pod_id has no SSH address yet (status: $(jq -r '.status' <<<"$POD_STATUS_JSON")). Wait a minute and try again."
    fi
    first="${ssh_field%%,*}"           # first node only
    first="$(echo "$first" | xargs)"   # trim spaces
    POD_USER_HOST="${first%% -p *}"
    if [[ "$first" == *" -p "* ]]; then POD_SSH_PORT="${first##* -p }"; else POD_SSH_PORT=22; fi
    [[ "$POD_USER_HOST" == *@* ]] || POD_USER_HOST="root@$POD_USER_HOST"
}

# The SSH options every script uses. accept-new = trust a brand-new pod the first time,
# but refuse loudly if a known address suddenly shows a different key.
ssh_opts() {
    printf '%s\n' -i "$PI_KEY" -p "$POD_SSH_PORT" \
        -o IdentitiesOnly=yes \
        -o StrictHostKeyChecking=accept-new \
        -o UserKnownHostsFile="$PI_KNOWN_HOSTS" \
        -o ServerAliveInterval=30 -o ServerAliveCountMax=4
}
