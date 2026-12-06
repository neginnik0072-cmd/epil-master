#!/bin/bash
set -euo pipefail
umask 077
config="$HOME/.config/epil-master"
destination="$HOME/Library/Application Support/Epil_master/Backups"
mkdir -p "$destination"
chmod 700 "$destination"
date_tag=$(TZ=Asia/Yekaterinburg date '+%Y-%m-%d')
archive="$destination/Epil_master-$date_tag.tar.gz.age"
if [[ -s "$archive" ]]; then
    printf 'Backup already present: %s\n' "$archive"
    exit 0
fi
partial=$(mktemp "$destination/.epil-backup.XXXXXXXX")
trap 'rm -f -- "$partial"' EXIT
/usr/bin/ssh -F "$config/backup-ssh.conf" epil-backup /usr/bin/python3 -I -B /srv/epil-master/backup/export.py \
    | "$config/bin/age" --encrypt -R "$config/backup-recipient" > "$partial"
test -s "$partial"
ln "$partial" "$archive"
printf 'Encrypted backup saved: %s\n' "$archive"
