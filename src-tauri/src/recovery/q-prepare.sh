# Appended only after native confirmation and an SSH host-pinned recheck.
q_prepare() {
    q_check expanded && [ "$boot" = "$1" ] && [ -c /dev/ubi0 ] || return 1
    # Leave the RAM lock in place even if the write fails or SSH disconnects.
    mkdir /tmp/smartsafehub-oem-recovery.lock || return 1
    q_mounts 2 && q_layout ' 0:kernel:36 1:rootfs:52 2:rootfs_data:767' 0 || return 1
    /usr/sbin/ubirmvol /dev/ubi0 -N rootfs_data >&2 || return 1
    [ "$(cat /sys/class/ubi/ubi0/avail_eraseblocks)" = 767 ] || return 1
    /usr/sbin/ubimkvol /dev/ubi0 -n 2 -N rootfs_data -s 33648640 -t dynamic >&2 || return 1
    q_layout ' 0:kernel:36 1:rootfs:52 2:rootfs_data:265' 502 && q_mounts 2 || return 1
    printf 'PREPARED available_pebs=502 released_pebs=767 oem_reserved_pebs=265 boot_mac=%s\n' "$boot"
}
