#!/bin/sh
# Firewall, limites e rede dos processos em sandbox (SPEC §9.1).
set -efu

NET_SYSCTL=/run/plugway-net-sysctl

# O nsjail inicia "pasta" pelo PATH, com argumentos que abririam o loopback do contêiner; este modo os troca.
if [ "${0##*/}" = pasta ]; then
  for target in "$@"; do :; done
  # O nsjail chama o pasta antes do exec do processo. Entre a troca de uid e o exec, o kernel nega ao pasta os namespaces dele.
  while read -r name < "/proc/$target/comm" && [ "$name" = nsjail ]; do sleep 0.01; done
  # -4 só desliga o IPv6 do pasta. A interface que ele cria a seguir herda este padrão, e o kernel não dá a ela endereço nem rota IPv6.
  # Uma falha aqui não decide nada: o pacote só começa se a espera pela rede (src/jail.ts) confirmar o resultado na própria interface.
  nsenter -t "$target" -U -n --preserve-credentials /bin/sh -c 'echo 1 > "$1"' sh "$NET_SYSCTL/ipv6/conf/default/disable_ipv6" || :
  # uid 0 é o dono do user namespace do jail; o gid da instalação faz o firewall alcançar esta saída.
  # Depois da troca de uid, o pasta não pode ler /proc/<pid>/ns e, por isso, não vigia o fim do processo: o kernel o encerra
  # quando o nsjail morre. Trocar de gid apaga o pdeathsig; o setpriv troca antes e o define de novo. O nsjail pode ter morrido
  # antes disso, sem gerar sinal: a rede só é aberta se ele ainda for o pai.
  exec setpriv --regid "${PLUGWAY_JAIL_GID:?}" --clear-groups --pdeathsig KILL \
    /bin/sh -c 'read -r parent < "/proc/$PPID/comm" && [ "$parent" = nsjail ] && exec "$@"' sh \
    /usr/local/libexec/passt/pasta --config-net -f -q --runas "0:$PLUGWAY_JAIL_GID" --no-netns-quit \
    -4 --no-map-gw --no-dhcp -t none -u none -T none -U none \
    -a 10.255.255.2 -n 255.255.255.0 -g 10.255.255.1 -I eth0 --dns-forward 10.255.255.53 "$target"
fi

# JAIL_DIAGNOSTIC_UID_MIN..JAIL_UID_MAX (src/jail.ts). Cada instalação usa o mesmo número como uid e gid.
JAIL_IDS="19996-29999"
FIREWALL_STATE=/run/plugway-firewall

firewall_state() {
  for save in iptables-save ip6tables-save; do
    table=$("$save" -t filter) || return 1
    printf '%s\n' "$save"
    printf '%s\n' "$table" | awk -v uid_jump="-A OUTPUT -m owner --uid-owner $JAIL_IDS -j PLUGWAY_JAIL" \
      -v gid_jump="-A OUTPUT -m owner --gid-owner $JAIL_IDS -j PLUGWAY_JAIL" '
      /^:OUTPUT DROP / { closed = 1 }
      /^-A OUTPUT / { output[++outputs] = $0 }
      /^-A PLUGWAY_JAIL / { print; chain_seen = 1 }
      END { if (output[1] != uid_jump || output[2] != gid_jump || !chain_seen || !closed) exit 1 }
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
  --run-protected-jail | --run-jail)
    export PATH=/usr/local/libexec/plugway:/usr/sbin:/usr/bin:/sbin:/bin
    if [ "$1" = --run-protected-jail ] && ! check_firewall 2>/dev/null; then
      echo "runner: firewall do sandbox não confirmado" >&2
      exit 1
    fi
    export PLUGWAY_JAIL_GID="$2"
    shift 2
    exec /usr/local/bin/nsjail "$@"
    ;;
esac

# O destino só é liberado com uma marca de cada rede negada. Perder uma regra deixa os pacotes ativos sem saída, em vez de
# abrir aquela rede. A marca tem 32 bits: com mais redes que isso, o iptables recusa a regra e o runner recusa pacotes.
apply_filter() {
  ipt="$1"
  bit=1
  shift
  "$ipt" -N PLUGWAY_JAIL 2>/dev/null || "$ipt" -F PLUGWAY_JAIL || return 1
  # DNS embutido do Docker (127.0.0.11, porta aleatória via NAT).
  [ "$ipt" = ip6tables ] || "$ipt" -A PLUGWAY_JAIL -d 127.0.0.11/32 -j ACCEPT || return 1
  for net in "$@"; do
    "$ipt" -A PLUGWAY_JAIL ! -d "$net" -j MARK --or-mark "$bit" || return 1
    bit=$((bit * 2))
  done
  "$ipt" -A PLUGWAY_JAIL -m mark --mark "$((bit - 1))/$((bit - 1))" -j ACCEPT || return 1
  "$ipt" -A PLUGWAY_JAIL -j REJECT || return 1
  # O resto da saída é negado, menos a do próprio runner.
  "$ipt" -A OUTPUT -m owner ! --gid-owner "$JAIL_IDS" -j ACCEPT || return 1
  # Por uid para o processo e por gid para o pasta, que é quem abre as conexões no contêiner.
  for owner in gid uid; do
    "$ipt" -D OUTPUT -m owner "--$owner-owner" "$JAIL_IDS" -j PLUGWAY_JAIL 2>/dev/null || :
    "$ipt" -I OUTPUT 1 -m owner "--$owner-owner" "$JAIL_IDS" -j PLUGWAY_JAIL || return 1
  done
  "$ipt" -P OUTPUT DROP
}

# cgroup v2 delegado para os jails: /sys/fs/cgroup/jails com memory, pids e cpu.
# O nsjail cria um cgroup por processo ali dentro (ver src/jail.ts).
setup_cgroup() {
  cg=/sys/fs/cgroup
  [ -f "$cg/cgroup.controllers" ] || { echo "runner: cgroup v2 ausente"; return 1; }
  mount -o remount,rw "$cg" 2>/dev/null || true
  mkdir -p "$cg/runner" "$cg/jails" || return 1
  # Regra "no internal processes": tira todo mundo da raiz antes de ligar os controllers. Um processo que entra no
  # contêiner no meio disto, como uma verificação de saúde, ocupa a raiz de novo, e o kernel recusa a escrita.
  tries=0
  until
    while read -r pid; do echo "$pid" > "$cg/runner/cgroup.procs" 2>/dev/null || true; done < "$cg/cgroup.procs"
    echo "+memory +pids +cpu" 2>/dev/null > "$cg/cgroup.subtree_control"
  do
    [ $((tries += 1)) -lt 50 ] || return 1
    sleep 0.1
  done
  echo "+memory +pids +cpu" > "$cg/jails/cgroup.subtree_control" || return 1
  echo "runner: cgroup v2 pronto em $cg/jails"
}

prepare_firewall() {
  deny4="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4 240.0.0.0/4"
  deny6="::1/128 ::/128 ::ffff:0:0/96 fc00::/7 fe80::/10 ff00::/8"
  # CIDRs extras, ex. o IP público do próprio host (painel do Coolify, SSH, portas publicadas).
  extra=$(printf '%s' "${RUNNER_DENY_EXTRA:-}" | tr ',' ' ') || return 1
  for net in $extra; do
    case "$net" in
      *:*) deny6="$deny6 $net" ;;
      *) deny4="$deny4 $net" ;;
    esac
  done
  apply_filter iptables $deny4 || return 1
  if [ "${NODE_ENV:-}" = production ] || ip6tables -L OUTPUT >/dev/null 2>&1; then
    apply_filter ip6tables $deny6
  else
    echo "runner: ip6tables indisponível, IPv6 não filtrado" >&2
  fi
}

record_firewall() {
  snapshot=$(firewall_state) || return 1
  (umask 077; printf '%s\n' "$snapshot" > "$FIREWALL_STATE")
}

# O nó é criado aqui, e não declarado no compose, para que um host sem tun recuse pacotes sem derrubar o runner.
prepare_network() {
  printf 'nameserver 10.255.255.53\n' > /run/plugway-resolv.conf || return 1
  # Com os caminhos do sistema protegidos, /proc/sys fica somente leitura no contêiner. Esta cópia gravável só traz os ajustes de rede.
  mkdir -p "$NET_SYSCTL" && mount --bind /proc/sys/net "$NET_SYSCTL" || return 1
  mount -o remount,bind,rw,nosuid,nodev,noexec "$NET_SYSCTL" || return 1
  [ -c /dev/net/tun ] || { mkdir -p /dev/net && mknod -m 600 /dev/net/tun c 10 200; }
}

prepare_network || echo "runner: rede dos processos indisponível" >&2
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
