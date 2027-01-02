//! What Windows knows about the internet, the sound, the drives and the battery.

use std::cell::OnceCell;

use windows::Win32::Networking::NetworkListManager::{INetworkListManager, NLM_CONNECTIVITY_IPV4_INTERNET, NLM_CONNECTIVITY_IPV6_INTERNET, NetworkListManager};
use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows_sys::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows_sys::Win32::System::WindowsProgramming::{DRIVE_FIXED, DRIVE_REMOVABLE};

use super::{Drive, Seen};
use crate::outputs;

pub fn look() -> Seen {
    let (is_charging, percent) = battery();
    Seen { is_online: is_online(), sound: outputs::current(), drives: drives(), is_charging, percent }
}

/// What the network icon shows. True when nobody knows.
fn is_online() -> bool {
    thread_local!(static NETWORKS: OnceCell<Option<INetworkListManager>> = const { OnceCell::new() });
    NETWORKS.with(|networks| {
        // SAFETY: COM is started first on this thread, and the manager stays on it.
        let networks = networks.get_or_init(|| unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&NetworkListManager, None, CLSCTX_ALL).ok()
        });
        // SAFETY: as above.
        let reach = networks.as_ref().and_then(|networks| unsafe { networks.GetConnectivity() }.ok());
        reach.is_none_or(|reach| reach.0 & (NLM_CONNECTIVITY_IPV4_INTERNET.0 | NLM_CONNECTIVITY_IPV6_INTERNET.0) != 0)
    })
}

/// Whether it charges, and how full it is; None without a battery.
fn battery() -> (Option<bool>, u8) {
    const NO_BATTERY: u8 = 128;
    const UNKNOWN: u8 = 255;
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: Windows fills the whole struct, or says that it did not.
    let is_read = unsafe { GetSystemPowerStatus(&mut status) } != 0;
    let is_known = is_read && status.ACLineStatus != UNKNOWN && status.BatteryFlag & NO_BATTERY == 0;
    (is_known.then_some(status.ACLineStatus == 1), status.BatteryLifePercent.min(100))
}

/// Disks and USB sticks, without the drives of Google Drive: those come and go with its app.
fn drives() -> Vec<Drive> {
    // SAFETY: no arguments.
    let there = unsafe { GetLogicalDrives() };
    (0..26u8).filter(|n| there & 1 << n != 0).filter_map(|n| drive((b'A' + n) as char)).collect()
}

fn drive(letter: char) -> Option<Drive> {
    let root: Vec<u16> = format!("{letter}:\\\0").encode_utf16().collect();
    let (mut label, mut free, mut size) = ([0u16; 261], 0u64, 0u64);
    // SAFETY: the name ends with a zero, and the buffer is as long as it says.
    let is_there = unsafe {
        matches!(GetDriveTypeW(root.as_ptr()), DRIVE_FIXED | DRIVE_REMOVABLE)
            && GetVolumeInformationW(
                root.as_ptr(),
                label.as_mut_ptr(),
                label.len() as u32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
            ) != 0
            && GetDiskFreeSpaceExW(root.as_ptr(), &mut free, &mut size, std::ptr::null_mut()) != 0
    };
    let name = String::from_utf16_lossy(label.split(|c| *c == 0).next().unwrap_or_default());
    (is_there && !name.contains('@') && !name.contains("Google Drive")).then_some(Drive { letter, name, free, size })
}
