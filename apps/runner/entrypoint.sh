#!/bin/sh
# Firewall dos processos em sandbox (SPEC §9.1).
# Os jails compartilham a rede do runner; o filtro inclui JAIL_DIAGNOSTIC_UID_MIN..JAIL_UID_MAX (src/jail.ts).
set -efu

UIDS="19996-29999"
FIREWALL_STATE=/run/plugway-firewall

firewall_state() {
  for save in iptables-save ip6tables-save; do
    table=$("$save" -t filter) || return 1
    printf '%s\n' "$save"
    printf '%s\n' "$table" | awk -v jump="-A OUTPUT -m owner --uid-owner $UIDS -j PLUGWAY_JAIL" '
      /^-A OUTPUT / && !output_seen++ { correct_jump = ($0 == jump) }
      /^-A PLUGWAY_JAIL / { print; chain_seen = 1 }
      END { if (!correct_jump || !chain_seen) exit 1 }
    ' || return 1
  done
}

check_firewall() {
  expected=$(cat "$FIREWALL_STATE") || return 1
  current=$(firewall_state) || return 1
  [ "$current" = "$expected" ]
}

case "${1:-}" in
  --check-sandbox)
    export PATH=/usr/sbin:/usr/bin:/sbin:/bin
    check_firewall
    exit
    ;;
  --run-protected-jail)
    shift
    export PATH=/usr/sbin:/usr/bin:/sbin:/bin
    check_firewall 2>/dev/null || { echo "runner: firewall do sandbox não confirmado" >&2; exit 1; }
    exec /usr/local/bin/nsjail "$@"
    ;;
esac

apply_v4() {
  iptables -N PLUGWAY_JAIL 2>/dev/null || iptables -F PLUGWAY_JAIL || return 1
  # DNS embutido do Docker (127.0.0.11, porta aleatória via NAT).
  iptables -A PLUGWAY_JAIL -d 127.0.0.11/32 -j RETURN || return 1
  for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4 240.0.0.0/4; do
    iptables -A PLUGWAY_JAIL -d "$net" -j REJECT || return 1
  done
  iptables -D OUTPUT -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL 2>/dev/null || :
  iptables -I OUTPUT 1 -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL
}

apply_v6() {
  ip6tables -N PLUGWAY_JAIL 2>/dev/null || ip6tables -F PLUGWAY_JAIL || return 1
  for net in ::1/128 ::/128 ::ffff:0:0/96 fc00::/7 fe80::/10 ff00::/8; do
    ip6tables -A PLUGWAY_JAIL -d "$net" -j REJECT || return 1
  done
  ip6tables -D OUTPUT -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL 2>/dev/null || :
  ip6tables -I OUTPUT 1 -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL
}

apply_extra() {
  # CIDRs extras, ex. o IP público do próprio host (painel do Coolify, SSH, portas publicadas).
  extra=$(printf '%s' "${RUNNER_DENY_EXTRA:-}" | tr ',' ' ') || return 1
  for net in $extra; do
    case "$net" in
      *:*) ip6tables -A PLUGWAY_JAIL -d "$net" -j REJECT || return 1 ;;
      *) iptables -A PLUGWAY_JAIL -d "$net" -j REJECT || return 1 ;;
    esac
  done
}

# cgroup v2 delegado para os jails: /sys/fs/cgroup/jails com memory, pids e cpu.
# O nsjail cria um cgroup por processo ali dentro (ver src/jail.ts).
setup_cgroup() {
  cg=/sys/fs/cgroup
  [ -f "$cg/cgroup.controllers" ] || { echo "runner: cgroup v2 ausente"; return 1; }
  mount -o remount,rw "$cg" 2>/dev/null || true
  mkdir -p "$cg/runner" "$cg/jails" || return 1
  # Regra "no internal processes": tira todo mundo da raiz antes de ligar os controllers.
  while read -r pid; do echo "$pid" > "$cg/runner/cgroup.procs" 2>/dev/null || true; done < "$cg/cgroup.procs"
  echo "+memory +pids +cpu" > "$cg/cgroup.subtree_control" || return 1
  echo "+memory +pids +cpu" > "$cg/jails/cgroup.subtree_control" || return 1
  echo "runner: cgroup v2 pronto em $cg/jails"
}

prepare_firewall() {
  apply_v4 || return 1
  if [ "${NODE_ENV:-}" = production ] || ip6tables -L OUTPUT >/dev/null 2>&1; then
    apply_v6 || return 1
  else
    echo "runner: ip6tables indisponível, IPv6 não filtrado" >&2
  fi
  apply_extra
}

record_firewall() {
  snapshot=$(firewall_state) || return 1
  (umask 077; printf '%s\n' "$snapshot" > "$FIREWALL_STATE")
}

firewall_ready=0
if rm -f "$FIREWALL_STATE" && prepare_firewall; then
  firewall_ready=1
elif [ "${NODE_ENV:-}" = production ]; then
  echo "runner: firewall do sandbox indisponível" >&2
else
  exit 1
fi
if setup_cgroup; then
  if [ "$firewall_ready" = 1 ]; then
    record_firewall || echo "runner: firewall do sandbox não confirmado" >&2
  fi
else
  echo "runner: limites por processo indisponíveis" >&2
fi

exec "$@"
