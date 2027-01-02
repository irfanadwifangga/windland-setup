//! Windows' own decoders (Media Foundation), looked up when they are needed: Windows N and Windows
//! Server can be without them, and a program that is linked to them does not even start there.

use std::ffi::c_void;
use std::path::Path;
use std::sync::OnceLock;

use windows::Win32::Media::MediaFoundation::{IMFMediaType, IMFSourceReader, MF_VERSION, MFSTARTUP_LITE};
use windows::core::{HRESULT, HSTRING, Interface, PCWSTR, Result};
use windows_sys::Win32::Foundation::FARPROC;
use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW};
use windows_sys::core::{PCSTR, s, w};

type Startup = unsafe extern "system" fn(version: u32, flags: u32) -> HRESULT;
type CreateType = unsafe extern "system" fn(made: *mut *mut c_void) -> HRESULT;
type CreateReader = unsafe extern "system" fn(url: PCWSTR, attributes: *mut c_void, made: *mut *mut c_void) -> HRESULT;

pub struct Decoders {
    create_type: CreateType,
    create_reader: CreateReader,
}

/// None on a Windows without them.
pub fn find() -> Option<&'static Decoders> {
    static FOUND: OnceLock<Option<Decoders>> = OnceLock::new();
    FOUND.get_or_init(load).as_ref()
}

fn load() -> Option<Decoders> {
    // SAFETY: these are the signatures in mfapi.h and mfreadwrite.h, and the DLLs stay loaded.
    unsafe {
        let startup: Startup = std::mem::transmute(function(w!("mfplat.dll"), s!("MFStartup"))?);
        let create_type: CreateType = std::mem::transmute(function(w!("mfplat.dll"), s!("MFCreateMediaType"))?);
        let create_reader: CreateReader = std::mem::transmute(function(w!("mfreadwrite.dll"), s!("MFCreateSourceReaderFromURL"))?);
        startup(MF_VERSION, MFSTARTUP_LITE).is_ok().then_some(Decoders { create_type, create_reader })
    }
}

fn function(library: *const u16, name: PCSTR) -> FARPROC {
    // SAFETY: both names end with a zero; only Windows' own folder is searched.
    unsafe {
        let library = LoadLibraryExW(library, std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32);
        if library.is_null() { None } else { GetProcAddress(library, name) }
    }
}

impl Decoders {
    pub fn media_type(&self) -> Result<IMFMediaType> {
        let mut made = std::ptr::null_mut();
        // SAFETY: when it says that it worked, it has made one, and that is ours.
        unsafe {
            (self.create_type)(&mut made).ok()?;
            Ok(IMFMediaType::from_raw(made))
        }
    }

    pub fn reader(&self, path: &Path) -> Result<IMFSourceReader> {
        let mut made = std::ptr::null_mut();
        // SAFETY: as above, and the path lives until it returns.
        unsafe {
            (self.create_reader)(PCWSTR(HSTRING::from(path.as_os_str()).as_ptr()), std::ptr::null_mut(), &mut made).ok()?;
            Ok(IMFSourceReader::from_raw(made))
        }
    }
}
