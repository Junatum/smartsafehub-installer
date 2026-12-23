# Only in the AX3000Q read-only squashfs environment. No mounted data allowed.
q_mounts() {
    for table in /proc/self/mountinfo /proc/1/mountinfo; do
        awk -v data="$1" '
        { for(i=7;i<=NF && $i!="-";i++) {}
          if(i+3>NF) {bad=1; next}
          fs=$(i+1); src=$(i+2)
          if($5=="/overlay" || fs=="ubifs" || fs=="overlay" ||
             src ~ /rootfs_data/ || src ~ ("ubi(block)?0_" data "$")) bad=1
          if($5=="/" && fs=="squashfs" && $6~/(^|,)ro(,|$)/ && $(i+3)~/(^|,)ro(,|$)/) root++
          if($5=="/tmp" && fs=="tmpfs" && $6~/(^|,)rw(,|$)/) ram++
        } END {exit !(root==1 && ram==1 && !bad)}' "$table" || return 1
    done
}
q_layout() (
    base=/sys/class/ubi/ubi0
    [ "$(cat /sys/class/mtd/mtd4/name)" = ubi ] &&
    [ "$(cat /sys/class/mtd/mtd4/size)" = 115343360 ] &&
    [ "$(cat /sys/class/mtd/mtd4/erasesize)" = 131072 ] &&
    [ "$(cat "$base/mtd_num")" = 4 ] &&
    [ "$(cat "$base/eraseblock_size")" = 126976 ] &&
    [ "$(cat "$base/total_eraseblocks")" = 880 ] &&
    [ "$(cat "$base/ro_mode")" = 0 ] &&
    [ "$(cat "$base/volumes_count")" = 3 ] &&
    [ "$(cat "$base/avail_eraseblocks")" = "$2" ] || exit 1
    layout=''
    for vol in "${base}_"*; do
        [ "$(cat "$vol/type")" = dynamic ] &&
        [ "$(cat "$vol/corrupted")" = 0 ] &&
        [ "$(cat "$vol/upd_marker")" = 0 ] || exit 1
        layout="$layout ${vol##*_}:$(cat "$vol/name"):$(cat "$vol/reserved_ebs")"
    done
    [ "$layout" = "$1" ]
)
q_identity() {
    [ "$(id -u)" = 0 ] && [ -f /tmp/failsafe ] &&
    [ "$(cat /tmp/sysinfo/board_name)" = iptime,ax3000q ] &&
    tr '\000' '\n' </proc/device-tree/compatible | grep -Fxq iptime,ax3000q || return 1
    meta=/usr/share/smartsafehub/firmware.json
    [ "$(jsonfilter -i "$meta" -e '@.device_code')" = iptime-ax3000q ] &&
    [ "$(jsonfilter -i "$meta" -e '@.channel')" = "${q_channel:-beta}" ] &&
    [ "$(jsonfilter -i "$meta" -e '@.region')" = KR ] || return 1
    build="$(jsonfilter -i "$meta" -e '@.build_id')" || return 1
    [ -z "${registered_build:-}" ] || [ "$build" = "$registered_build" ] || return 1
    case "$build" in
        20261222T084748Z-252b729f6060) ;;
        20261222T135926Z-252b729f6060|"${registered_build:-disabled}")
            [ "$build" != disabled ] || return 1
            hash="$(sha256sum /www/cgi-bin/smartsafehub-install-status)" || return 1
            [ "${hash%% *}" = a24581ef3f1371682dc4a5001f0be308642067f30271ded69d8181efefd9c934 ] || return 1 ;;
        *) return 1 ;;
    esac
}
q_env() (
    [ "$(cat /sys/class/mtd/mtd1/name)" = u-boot-env ] &&
    [ "$(cat /sys/class/mtd/mtd1/size)" = 524288 ] &&
    [ "$(cat /sys/class/mtd/mtd1/erasesize)" = 131072 ] &&
    [ -c /dev/mtd1 ] || exit 1
    dir="$(mktemp -d /tmp/sshq.XXXXXX)" || exit 1
    trap 'rm -f "$dir/config" "$dir/errors"; rmdir "$dir"' EXIT
    printf '/dev/mtd1 0x0 0x20000 0x20000 1\n' > "$dir/config" || exit 1
    values="$(/usr/sbin/fw_printenv -c "$dir/config" product_id ethaddr 2>"$dir/errors")" || exit 1
    [ ! -s "$dir/errors" ] && [ "$(printf '%s\n' "$values" | sed -n 's/^product_id=//p')" = ax3000q ] || exit 1
    mac="$(printf '%s\n' "$values" | sed -n 's/^ethaddr=//p' | tr 'a-f:' 'A-F-')"
    [ "${#mac}" = 17 ] && [ "$mac" != 00-00-00-00-00-00 ] &&
    printf '%s\n' "$mac" | grep -Eq '^[0-9A-F][02468ACE](-[0-9A-F]{2}){5}$' || exit 1
    printf '%s' "$mac"
)
q_check() {
    umask 077
    q_identity && [ -x /usr/sbin/ubirmvol ] && [ -x /usr/sbin/ubimkvol ] || return 1
    if [ "$1" = expanded ]; then
        { [ "$build" = 20261222T135926Z-252b729f6060 ] || [ "$build" = "${registered_build:-disabled}" ]; } &&
        q_layout ' 0:kernel:36 1:rootfs:52 2:rootfs_data:767' 0 && q_mounts 2 || return 1
    else
        case "$1" in compact) ;; *) return 1 ;; esac
        if q_layout ' 0:rootfs_data:265 1:kernel:36 2:rootfs:52' 502; then
            q_mounts 0 || return 1
        elif q_layout ' 0:kernel:36 1:rootfs:52 2:rootfs_data:265' 502; then
            q_mounts 2 || return 1
        else
            q_layout ' 1:kernel:36 2:rootfs:52 3:rootfs_data:265' 502 && q_mounts 3 || return 1
        fi
    fi
    boot="$(q_env)" || return 1
}
