#!/usr/bin/env bash
# Egress lock for the agents' computers (server/computer.ts, Docker network "teamwerk-computers"):
# containers on that network may reach the internet, but not the cloud metadata service (169.254.0.0/16)
# and not the host itself (any local address: Plush, gateway, team processes, noVNC, SSH …).
#
# Installed by deploy/setup.sh as /usr/local/sbin/teamwerk-computer-egress (root-owned) and run on every
# setup.sh run and before every start of teamwerk.service (ExecStartPre=+), because the rules don't survive a reboot.
# Idempotent. Every rule matches only source = the computers' subnet, so SSH and everything else on the host
# stays untouched.
#   - DOCKER-USER (FORWARD): traffic that leaves via the host, e.g. to 169.254.169.254.
#   - INPUT: traffic to the host's own addresses never passes FORWARD, so it needs a jump in INPUT, too.
# Replies to connections the host opened (e.g. noVNC via docker-proxy) stay allowed (ESTABLISHED,RELATED).
# DNS keeps working: on a user-defined network the containers ask Docker's resolver at 127.0.0.11 inside
# their own namespace, not an address of the host.
set -euo pipefail

NET="${TEAMWERK_COMPUTER_NETWORK:-teamwerk-computers}"
CHAIN=TEAMWERK-COMPUTERS

command -v iptables >/dev/null || { echo "computer-egress: iptables fehlt, keine Sperre gesetzt." >&2; exit 0; }
command -v docker >/dev/null || { echo "computer-egress: docker fehlt, keine Sperre gesetzt." >&2; exit 0; }

# Create the network up front (same options as ensureNetwork() in server/computer.ts) so its subnet is known.
if ! docker network inspect "$NET" >/dev/null 2>&1; then
  docker network create --driver bridge -o com.docker.network.bridge.enable_icc=false -o com.docker.network.bridge.name=tw-computers "$NET" >/dev/null
fi
SUBNETS="$(docker network inspect -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}' "$NET")"

iptables -w -N "$CHAIN" 2>/dev/null || true
iptables -w -F "$CHAIN"
iptables -w -A "$CHAIN" -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
iptables -w -A "$CHAIN" -d 169.254.0.0/16 -j DROP
iptables -w -A "$CHAIN" -m addrtype --dst-type LOCAL -j DROP
iptables -w -A "$CHAIN" -j RETURN

# Docker creates DOCKER-USER itself; if Docker hasn't run yet, create it (Docker then keeps it and its rules).
iptables -w -N DOCKER-USER 2>/dev/null || true

n=0
for s in $SUBNETS; do
  case "$s" in *:*) continue ;; esac # IPv6: the network has none (Docker default)
  for parent in DOCKER-USER INPUT; do
    iptables -w -C "$parent" -s "$s" -j "$CHAIN" 2>/dev/null || iptables -w -I "$parent" 1 -s "$s" -j "$CHAIN"
  done
  n=$((n + 1))
done
[ "$n" -gt 0 ] || { echo "computer-egress: kein IPv4-Subnetz für $NET gefunden, keine Sperre gesetzt." >&2; exit 1; }
echo "computer-egress: Sperre aktiv für $SUBNETS"
