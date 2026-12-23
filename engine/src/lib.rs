//! Cross-platform installation primitives. Transport is guarded by platform and device verification.
pub mod devices;
pub mod tftp;

pub mod firmware;

pub mod recovery;

pub mod boot;

pub mod stock;
pub mod ax3000q;
