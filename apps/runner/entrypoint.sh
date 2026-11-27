#!/bin/sh
# Firewall dos processos em sandbox (SPEC §9.1).
# Os jails compartilham a rede do runner; o filtro é por uid (faixa JAIL_UID_MIN..MAX em src/jail.ts).
set -eu

UIDS="20000-29999"

apply_v4() {
  iptables -N PLUGWAY_JAIL 2>/dev/null || iptables -F PLUGWAY_JAIL
  # DNS embutido do Docker (127.0.0.11, porta aleatória via NAT).
  iptables -A PLUGWAY_JAIL -d 127.0.0.11/32 -j RETURN
  for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4 240.0.0.0/4; do
    iptables -A PLUGWAY_JAIL -d "$net" -j REJECT
  done
  iptables -C OUTPUT -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL 2>/dev/null \
    || iptables -I OUTPUT 1 -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL
}

apply_v6() {
  ip6tables -N PLUGWAY_JAIL 2>/dev/null || ip6tables -F PLUGWAY_JAIL
  for net in ::1/128 ::/128 ::ffff:0:0/96 fc00::/7 fe80::/10 ff00::/8; do
    ip6tables -A PLUGWAY_JAIL -d "$net" -j REJECT
  done
  ip6tables -C OUTPUT -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL 2>/dev/null \
    || ip6tables -I OUTPUT 1 -m owner --uid-owner "$UIDS" -j PLUGWAY_JAIL
}

apply_extra() {
  # CIDRs extras, ex. o IP público do próprio host (painel do Coolify, SSH, portas publicadas).
  for net in $(echo "${RUNNER_DENY_EXTRA:-}" | tr ',' ' '); do
    case "$net" in
      *:*) ip6tables -A PLUGWAY_JAIL -d "$net" -j REJECT ;;
      *) iptables -A PLUGWAY_JAIL -d "$net" -j REJECT ;;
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

apply_v4
# IPv6 pode estar desligado no host; sem IPv6 não há o que filtrar.
if ip6tables -L OUTPUT >/dev/null 2>&1; then apply_v6; else echo "runner: ip6tables indisponível, IPv6 não filtrado"; fi
apply_extra
setup_cgroup || echo "runner: AVISO — sem cgroup v2; limites de memória/PIDs/CPU por processo desligados"

exec "$@"
