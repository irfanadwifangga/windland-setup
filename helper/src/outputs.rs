//! Sound output devices, for the launcher ("output"): which one Windows plays through, and
//! switching to another without opening Settings.
//!
//!   windland launcher outputs        { ok, devices: [{ id, name, default }] }
//!   windland launcher output <id>    { ok, name }   makes it the default for everything
//!
//! Windows has no public call to change the default device. Its own Sound settings use the
//! IPolicyConfig interface, which every switcher tool uses too: declared below with the
//! methods in their real order (COM finds a method by its place in the list).
//! Apps that play through ASIO (AIMP on the UMC) do not follow the Windows default.

use std::hash::{DefaultHasher, Hash, Hasher};

use serde::Serialize;
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::{DEVICE_STATE_ACTIVE, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, eMultimedia, eRender};
use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, STGM_READ};
use windows::core::{GUID, HRESULT, PCWSTR};

use crate::output;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub default: bool,
    #[serde(skip)]
    pub endpoint: String,
}

pub fn print() {
    match devices() {
        Ok(devices) => println!("{}", serde_json::json!({ "ok": true, "devices": devices })),
        Err(error) => output::print_error(&error.message()),
    }
}

pub fn set(id: &str) {
    let devices = match devices() {
        Ok(devices) => devices,
        Err(error) => return output::print_error(&error.message()),
    };
    let Some(device) = devices.into_iter().find(|device| device.id == id) else {
        return output::print_error("that device is not connected any more");
    };
    match policy::set_default(&device.endpoint) {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true, "name": device.name })),
        Err(error) => output::print_error(&error.message()),
    }
}

/// A short id for Zebar instead of Windows' long endpoint string.
pub fn short_id(endpoint: &str) -> String {
    let mut hasher = DefaultHasher::new();
    endpoint.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// The name of the one that Windows plays through.
pub fn current() -> Option<String> {
    devices().ok()?.into_iter().find(|device| device.default).map(|device| device.name)
}

fn devices() -> windows::core::Result<Vec<Device>> {
    // SAFETY: COM calls in the documented order; strings from GetId are freed after copying.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let default = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia).ok().and_then(|device| endpoint_id(&device));
        let collection = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        let mut list = Vec::new();
        for index in 0..collection.GetCount()? {
            let device = collection.Item(index)?;
            let Some(endpoint) = endpoint_id(&device) else { continue };
            let name = device
                .OpenPropertyStore(STGM_READ)
                .and_then(|store| store.GetValue(&PKEY_Device_FriendlyName))
                .map(|value| value.to_string())
                .unwrap_or_else(|_| endpoint.clone());
            list.push(Device { id: short_id(&endpoint), default: default.as_deref() == Some(endpoint.as_str()), name, endpoint });
        }
        list.sort_by(|a, b| b.default.cmp(&a.default).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok(list)
    }
}

unsafe fn endpoint_id(device: &IMMDevice) -> Option<String> {
    // SAFETY: GetId returns a CoTaskMem string that is ours to free.
    unsafe {
        let id = device.GetId().ok()?;
        let text = id.to_string().ok();
        CoTaskMemFree(Some(id.0 as *const _));
        text
    }
}

// Windows' own method names, kept so they match its documentation.
#[allow(non_snake_case)]
mod policy {
    use super::*;
    use std::ffi::c_void;

    const CLSID_POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    /// Windows' private interface behind the Sound settings. Only SetDefaultEndpoint is used;
    /// the others are there to keep its place in the method table right.
    #[windows_core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: windows_core::IUnknown {
        fn GetMixFormat(&self, device: PCWSTR, format: *mut *mut c_void) -> HRESULT;
        fn GetDeviceFormat(&self, device: PCWSTR, default: i32, format: *mut *mut c_void) -> HRESULT;
        fn ResetDeviceFormat(&self, device: PCWSTR) -> HRESULT;
        fn SetDeviceFormat(&self, device: PCWSTR, endpoint: *mut c_void, mix: *mut c_void) -> HRESULT;
        fn GetProcessingPeriod(&self, device: PCWSTR, default: i32, period: *mut i64, minimum: *mut i64) -> HRESULT;
        fn SetProcessingPeriod(&self, device: PCWSTR, period: *mut i64) -> HRESULT;
        fn GetShareMode(&self, device: PCWSTR, mode: *mut c_void) -> HRESULT;
        fn SetShareMode(&self, device: PCWSTR, mode: *mut c_void) -> HRESULT;
        fn GetPropertyValue(&self, device: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
        fn SetPropertyValue(&self, device: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
        fn SetDefaultEndpoint(&self, device: PCWSTR, role: i32) -> HRESULT;
        fn SetEndpointVisibility(&self, device: PCWSTR, visible: i32) -> HRESULT;
    }

    /// Default for all three roles (console, multimedia, communications), as Settings does.
    pub fn set_default(endpoint: &str) -> windows::core::Result<()> {
        let wide: Vec<u16> = endpoint.encode_utf16().chain(Some(0)).collect();
        // SAFETY: COM object made here; `wide` outlives the calls.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let config: IPolicyConfig = CoCreateInstance(&CLSID_POLICY_CONFIG, None, CLSCTX_ALL)?;
            for role in 0..3 {
                config.SetDefaultEndpoint(PCWSTR(wide.as_ptr()), role).ok()?;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_ids_are_stable_hex() {
        let id = short_id("{0.0.0.00000000}.{1b2c3d4e-0000-0000-0000-000000000000}");
        assert_eq!(id.len(), 16);
        assert!(id.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(id, short_id("{0.0.0.00000000}.{1b2c3d4e-0000-0000-0000-000000000000}"));
    }
}
