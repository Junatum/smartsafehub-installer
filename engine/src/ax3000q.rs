//! AX3000Q and AX3000SE (`ax3000q_v1`) build identity shared by installation and recovery.
//! Installation trusts the exact Stable pair resolved over the fixed Hub HTTPS
//! endpoint, like the AX3000SM. Recovery trusts the inspected ROM contract. No
//! build list is embedded, so a new firmware release needs no new Installer.

/// Pipeline build ID: `YYYYMMDDTHHMMSSZ-` and the 12-digit OpenWrt revision.
/// Only an ID in this exact form may reach the fixed router commands.
pub fn valid_build(id: &str) -> bool {
    id.len() == 29
        && id.bytes().enumerate().all(|(i, b)| match i {
            8 => b == b'T',
            15 => b == b'Z',
            16 => b == b'-',
            0..=14 => b.is_ascii_digit(),
            _ => b.is_ascii_digit() || matches!(b, b'a'..=b'f'),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_ids_are_exact_and_safe_for_fixed_commands() {
        let id = "20261224T010203Z-abcdef123456";
        assert!(valid_build(id));
        for bad in [
            "",
            "build-1",
            "20261224T010203Z-abcdef12345",
            "20261224T010203Z-abcdef1234567",
            "20261224T010203Z-ABCDEF123456",
            "20261224T01020;Z-abcdef123456",
            "20261224T010203Z-abcdef12345;",
            "20261224T010203Z abcdef123456",
            "20261224T010203Z-abcdef12345\n",
        ] {
            assert!(!valid_build(bad), "{bad:?}");
        }
    }
}
