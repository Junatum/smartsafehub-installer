//! Offline approvals for the AX3000Q. Only locally compiled pins or an
//! operator-signed extension may authorize a build. Never accept IPC pins.
use ring::signature::{UnparsedPublicKey, ED25519};
use std::{io::Read, path::Path, sync::OnceLock};
pub type QPin = (&'static str, &'static str, &'static str);
pub const COMPACT_ONLY: &str = "20261222T084748Z-252b729f6060";
pub const MANUAL: &str = "20261222T135926Z-252b729f6060";
const MANUAL_UPGRADE: &str = "463564362540d81276c8186ab6c956f4c4479bce5f83ac88deb1df8ff3f84e09";
const DOMAIN: &str = "SmartSafeHub/ax3000q_v1/catalog/1\n";
const MAX: usize = 256 * 1024;
static EXTRA: OnceLock<String> = OnceLock::new();

pub fn companion_matches(id: &str, f: &str, u: &str) -> bool {
    (id == MANUAL && u == MANUAL_UPGRADE) || q_pin_for(id) == Some((id, f, u))
}
fn hex(s: &str) -> bool {
    s.bytes()
        .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}
pub(crate) fn parse_q_pin(line: &str) -> Option<(&str, &str, &str)> {
    let mut parts = line.split(' ');
    let (id, f, u) = (parts.next()?, parts.next()?, parts.next()?);
    let bytes = id.as_bytes();
    if matches!(id, MANUAL | COMPACT_ONLY)
        || parts.next().is_some()
        || bytes.len() != 29
        || !bytes[..17].iter().enumerate().all(|(i, &b)| match i {
            8 => b == b'T',
            15 => b == b'Z',
            16 => b == b'-',
            _ => b.is_ascii_digit(),
        })
        || !hex(&id[17..])
        || f == u
        || ![f, u].iter().all(|s| s.len() == 64 && hex(s))
    {
        return None;
    }
    Some((id, f, u))
}
type Entry<'a> = (&'a str, (&'a str, &'a str, &'a str));
fn merge<'a>(list: &mut Vec<Entry<'a>>, text: &'a str) -> Option<()> {
    for line in text
        .lines()
        .filter(|s| !s.is_empty() && !s.starts_with('#'))
    {
        let (ch @ ("beta" | "stable"), data) = line.split_once(' ')? else {
            return None;
        };
        let pin = parse_q_pin(data)?;
        if let Some(old) = list.iter().find(|(_, p)| p.0 == pin.0) {
            if *old != (ch, pin) {
                return None;
            }
        } else {
            list.push((ch, pin));
        }
    }
    Some(())
}
fn base() -> Option<Vec<Entry<'static>>> {
    let mut list = Vec::new();
    let legacy = include_str!("q6.pin").trim();
    if legacy != "disabled" {
        list.push(("beta", parse_q_pin(legacy)?));
    }
    merge(&mut list, include_str!("q-verified.txt"))?;
    merge(&mut list, include_str!("q-releases.txt"))?;
    Some(list)
}
pub fn q_catalog() -> Vec<Entry<'static>> {
    let Some(mut list) = base() else {
        return vec![];
    };
    if let Some(text) = EXTRA.get() {
        if merge(&mut list, text).is_none() {
            return vec![];
        }
    }
    list
}
pub fn q_release(id: &str) -> Option<(&'static str, QPin)> {
    q_catalog().into_iter().find(|(_, p)| p.0 == id)
}
pub fn q_pin_for(id: &str) -> Option<QPin> {
    q_release(id).map(|(_, pin)| pin)
}
fn verified(key: &[u8], data: &[u8]) -> Option<String> {
    if data.len() <= 64 || data.len() > MAX {
        return None;
    }
    let (sig, msg) = data.split_at(64);
    UnparsedPublicKey::new(&ED25519, key)
        .verify(msg, sig)
        .ok()?;
    let body = std::str::from_utf8(msg).ok()?.strip_prefix(DOMAIN)?;
    let mut list = base()?;
    merge(&mut list, body)?;
    Some(body.to_owned())
}
/// Called once before rendering the catalog. Invalid external data cannot
/// override embedded pins or prevent recovery with an embedded image.
pub fn load_extension(path: &Path) -> Result<(), &'static str> {
    let s = include_str!("q-authority.hex").trim();
    if s == "disabled" {
        return Ok(());
    }
    if s.len() != 64 || !hex(s) {
        return Err("Invalid AX3000Q authority");
    }
    let key: Vec<_> = (0..64)
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect();
    let meta = match path.symlink_metadata() {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        _ => return Err("Cannot inspect AX3000Q catalog"),
    };
    if !meta.is_file() || meta.len() > MAX as u64 {
        return Err("Invalid AX3000Q catalog file");
    }
    let mut bytes = vec![];
    std::fs::File::open(path)
        .and_then(|f| f.take(MAX as u64 + 1).read_to_end(&mut bytes))
        .map_err(|_| "Cannot read AX3000Q catalog")?;
    EXTRA
        .set(verified(&key, &bytes).ok_or("Invalid AX3000Q approval")?)
        .map_err(|_| "Catalog already loaded")
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    #[test]
    fn field_verified_beta_is_available_without_external_data() {
        let (ch, p) = q_release("20261223T105411Z-252b729f6060").unwrap();
        assert_eq!(ch, "beta");
        assert!(companion_matches(p.0, p.1, p.2));
        assert!(!companion_matches(p.0, p.2, p.1));
    }

    #[test]
    fn signed_extensions_are_additive_and_bound_to_the_model() {
        let signer = Ed25519KeyPair::from_seed_unchecked(&[42; 32]).unwrap();
        let key = signer.public_key().as_ref();
        let sign = |msg: &str| [signer.sign(msg.as_bytes()).as_ref(), msg.as_bytes()].concat();
        let row = format!(
            "stable 20261225T010101Z-aaaaaaaaaaaa {} {}\n",
            "a".repeat(64),
            "b".repeat(64)
        );
        let mut data = sign(&format!("{DOMAIN}{row}"));
        assert_eq!(verified(key, &data).as_deref(), Some(row.as_str()));
        assert!(verified(&[0; 32], &data).is_none());
        assert!(verified(key, &sign(&row)).is_none());
        assert!(verified(key, &data[..64]).is_none());
        data[0] ^= 1;
        assert!(verified(key, &data).is_none());
        for bad in [
            "invalid".to_owned(),
            row.replace("stable", "test"),
            row.replace(
                "20261225T010101Z-aaaaaaaaaaaa",
                "20261223T105411Z-252b729f6060",
            ),
            row.replace("20261225T010101Z-aaaaaaaaaaaa", MANUAL),
        ] {
            assert!(verified(key, &sign(&format!("{DOMAIN}{row}{bad}"))).is_none());
        }
    }
}
