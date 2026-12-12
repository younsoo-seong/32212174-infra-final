#!/usr/bin/env bash
set -euo pipefail

ROLE="${1:?Usage: sudo ./harden.sh <lb|web|data>}"
VPN_CIDR="10.0.0.0/8"
LB_IP="10.0.11.241"
WEB01_IP="10.0.12.41"
WEB02_IP="10.0.12.4"
DATA_IP="10.0.11.227"

# 1. SSH 하드닝 (비밀번호 로그인 및 root 로그인 전면 차단, 공개키 인증만 허용)
cat << 'EOF' > /etc/ssh/sshd_config.d/99-clearledger-hardening.conf
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
X11Forwarding no
EOF
sshd -t && systemctl reload ssh

# 2. 운영 전용 최소 권한 서비스 계정 및 제한적 sudoers
id -u ledgerops &>/dev/null || useradd -m -s /bin/bash ledgerops
cat << 'EOF' > /etc/sudoers.d/ledgerops
ledgerops ALL=(root) NOPASSWD: /usr/bin/systemctl reload nginx, /usr/bin/docker compose *
EOF
chmod 440 /etc/sudoers.d/ledgerops

# 3. 환경변수(.env) 파일 권한 격리 (소유자 외 읽기 차단)
find /opt/clearledger -maxdepth 2 -name ".env" -exec chmod 600 {} \; 2>/dev/null || true

# 4. UFW 다층 방어 규칙 (기본 차단 + 계층별 최소 허용)
ufw --force reset
ufw default deny incoming
ufw default allow outgoing

case "$ROLE" in
  lb)
    ufw allow from "$VPN_CIDR" to any port 22 proto tcp
    ufw allow from "$VPN_CIDR" to any port 80 proto tcp
    ufw allow from "$VPN_CIDR" to any port 443 proto tcp
    ufw allow from "$DATA_IP" to any port 9100 proto tcp
    ;;
  web)
    ufw allow from "$LB_IP" to any port 22 proto tcp
    ufw allow from "$LB_IP" to any port 8000 proto tcp
    ufw allow from "$DATA_IP" to any port 9100 proto tcp
    ;;
  data)
    ufw allow from "$LB_IP" to any port 22 proto tcp
    ufw allow from "$VPN_CIDR" to any port 3000 proto tcp
    ufw allow from "$VPN_CIDR" to any port 9090 proto tcp
    for W_IP in "$WEB01_IP" "$WEB02_IP"; do
      ufw allow from "$W_IP" to any port 3306 proto tcp
      ufw allow from "$W_IP" to any port 6379 proto tcp
      ufw allow from "$W_IP" to any port 9000 proto tcp
    done
    ;;
  *)
    echo "Unknown role: $ROLE" >&2
    exit 1
    ;;
esac

ufw --force enable
ufw status verbose
