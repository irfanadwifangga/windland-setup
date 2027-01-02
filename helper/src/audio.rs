//! `windland audio watch [app]`: what an app is playing, as a few bars for the bar's visualizer.
//!
//! WASAPI loopback: with an app (the media card's, e.g. "AIMP.exe" or "Brave"), Windows hands
//! us a copy of that app's sound alone (process loopback, Windows 10 2004+); without one, or if
//! that is not possible, a copy of everything the default speakers play. Every 33 ms the last 2048 samples go through a
//! Hann window and an FFT, the spectrum is cut into bands spaced like hearing (log scale,
//! 50 Hz to 14 kHz), and each band becomes 0..1 against the loudest band of the last seconds
//! (automatic gain): a quiet player (AIMP at 40 %) moves the bars as much as a loud one.
//! The line printed:
//!
//!   { "ok": true, "bands": [0.42, 0.9, ...] }       (BANDS numbers, two decimals)
//!
//! When the PC is silent, one line of zeros is printed and then nothing until sound comes back.
//! AIMP often plays through ASIO, past Windows: then the song's file is read along (audio/file.rs).
//!
//! Only one runs at a time: a new one writes its process id to audio-watch.json and the older
//! ones stop when they see it (Zebar's kill of a spawned process does not always end it, and
//! the bar starts a new one whenever the shown app changes).
//! The FFT is written here (radix-2, ~30 lines) rather than taken from a crate: small enough
//! to read, and a good exercise.

use std::path::Path;
use std::time::{Duration, Instant};

use crate::media::aimp::{self, Aimp};
use crate::{lifetime, store};

mod decoders;
mod file;

const OWNER_FILE: &str = "audio-watch.json";

/// Is this process still the newest `audio watch`?
fn still_newest() -> bool {
    let owner: u32 = store::read(OWNER_FILE);
    owner == std::process::id() || owner == 0
}

pub const BANDS: usize = 24;
const FFT_SIZE: usize = 2048;
const FRAME: Duration = Duration::from_millis(33);
const LOW_HZ: f32 = 50.0;
const HIGH_HZ: f32 = 14_000.0;
/// The bars show this many dB below the loudest band of the last seconds.
const RANGE_DB: f32 = 42.0;
/// The reference falls back this much per frame when the music gets quieter (~5 dB/s).
const REF_FALL_DB: f32 = 0.15;
/// Below this the reference stops falling, so hiss in a pause is not blown up to full bars.
const REF_MIN_DB: f32 = -58.0;
/// Per frame: bars jump up at once and fall back by this share.
const FALL: f32 = 0.18;
/// How often AIMP is asked where it is, in frames. In between a clock runs on.
const ASK_EVERY: u32 = 8;

pub fn run(args: &[&str]) {
    match args {
        ["watch"] => watch(None),
        ["watch", "current"] => watch(crate::media::current_app_id()),
        ["watch", app] => watch(Some(app.to_string())),
        _ => crate::output::print_error("unknown action"),
    }
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// In-place iterative radix-2 FFT. `re.len()` must be a power of two.
pub fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    // Bit-reversal permutation: element i goes to the index with i's bits mirrored.
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    // Butterflies: combine halves of size len/2 into transforms of size len.
    let mut len = 2;
    while len <= n {
        let angle = -2.0 * std::f32::consts::PI / len as f32;
        for start in (0..n).step_by(len) {
            for k in 0..len / 2 {
                let (sin, cos) = (angle * k as f32).sin_cos();
                let (a, b) = (start + k, start + k + len / 2);
                let tr = re[b] * cos - im[b] * sin;
                let ti = re[b] * sin + im[b] * cos;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        len <<= 1;
    }
}

/// FFT bin edges of `BANDS` bands from LOW_HZ to HIGH_HZ, evenly spaced on a log scale.
pub fn band_edges(sample_rate: f32) -> Vec<usize> {
    let bin_hz = sample_rate / FFT_SIZE as f32;
    let ratio = (HIGH_HZ / LOW_HZ).powf(1.0 / BANDS as f32);
    (0..=BANDS)
        .map(|i| ((LOW_HZ * ratio.powi(i as i32)) / bin_hz).round() as usize)
        .map(|bin| bin.clamp(1, FFT_SIZE / 2))
        .collect()
}

/// dB per band (0 dB = a full-scale sine) from the newest `FFT_SIZE` samples (mono, -1..1).
pub fn spectrum(samples: &[f32], edges: &[usize]) -> Vec<f32> {
    let n = FFT_SIZE;
    let mut re: Vec<f32> = samples
        .iter()
        .enumerate()
        .map(|(i, s)| s * (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (n - 1) as f32).cos()))
        .collect();
    let mut im = vec![0.0; n];
    fft(&mut re, &mut im);
    edges
        .windows(2)
        .map(|edge| {
            let (from, to) = (edge[0], edge[1].max(edge[0] + 1));
            // Loudest bin in the band; amplitude scaled so a full-scale sine reads 0 dB
            // (the Hann window halves it, hence n / 4).
            let peak = (from..to.min(n / 2)).map(|k| (re[k] * re[k] + im[k] * im[k]).sqrt()).fold(0.0, f32::max);
            20.0 * (peak / (n as f32 / 4.0)).max(1e-9).log10()
        })
        .collect()
}

/// Automatic gain: remembers the loudest band of the last seconds and shows every band
/// relative to it, RANGE_DB deep.
pub struct Leveler {
    reference: f32,
}

impl Default for Leveler {
    fn default() -> Self {
        Leveler { reference: REF_MIN_DB }
    }
}

impl Leveler {
    /// 0..1 per band from dB values.
    pub fn level(&mut self, db: &[f32]) -> Vec<f32> {
        let loudest = db.iter().copied().fold(f32::MIN, f32::max);
        self.reference = if loudest > self.reference { loudest } else { (self.reference - REF_FALL_DB).max(REF_MIN_DB) };
        db.iter().map(|&value| ((value - (self.reference - RANGE_DB)) / RANGE_DB).clamp(0.0, 1.0)).collect()
    }
}

/// Bars rise at once and fall smoothly.
pub fn smooth(shown: &mut [f32], fresh: &[f32]) {
    for (bar, &value) in shown.iter_mut().zip(fresh) {
        *bar = if value > *bar { value } else { (*bar - FALL).max(value) };
    }
}

fn line(bands: &[f32]) -> String {
    let rounded: Vec<f32> = bands.iter().map(|v| (v * 100.0).round() / 100.0).collect();
    serde_json::json!({ "ok": true, "bands": rounded }).to_string()
}

/// The bars, from one frame to the next.
struct Bars {
    edges: Vec<usize>,
    leveler: Leveler,
    shown: [f32; BANDS],
}

impl Bars {
    fn new(sample_rate: u32) -> Self {
        Bars { edges: band_edges(sample_rate as f32), leveler: Leveler::default(), shown: [0.0; BANDS] }
    }

    /// The line for the last `FFT_SIZE` samples; None for silence, which lets the bars fall.
    fn next(&mut self, samples: Option<&[f32]>) -> String {
        let fresh = samples.map_or_else(|| vec![0.0; BANDS], |samples| self.leveler.level(&spectrum(samples, &self.edges)));
        smooth(&mut self.shown, &fresh);
        line(&self.shown)
    }
}

// ---------------------------------------------------------------------------------------------
// The loop

fn watch(app: Option<String>) {
    let _ = store::write(OWNER_FILE, &std::process::id());
    let mut last = String::new();
    lifetime::print_if_changed(&mut last, line(&[0.0; BANDS]));
    lifetime::exit_with_parent();
    let is_aimp = app.as_deref().is_some_and(aimp::is_aimp);
    // Windows heard nothing from it while it played.
    let mut is_deaf = false;
    loop {
        if !still_newest() {
            return;
        }
        // Ends on an error (the speakers changed) or after a long silence (the app may play from
        // another process now): look up the app's process and open again.
        match Aimp::find() {
            Some(aimp) if is_deaf => follow(&aimp, &mut last),
            _ => match capture(app.as_deref(), &mut last) {
                Ok(()) if is_aimp && !is_deaf => is_deaf = true,
                result => {
                    let _ = result.inspect_err(cannot_read);
                    std::thread::sleep(Duration::from_secs(1));
                }
            },
        }
    }
}

/// Reads along in the file that AIMP plays, until it stops.
fn follow(aimp: &Aimp, last: &mut String) {
    let silence = line(&[0.0; BANDS]);
    let mut path = String::new();
    // None for a file that Windows cannot read.
    let mut song: Option<(file::Song, Bars)> = None;
    let (mut position, mut asked) = (0.0, Instant::now());
    for frame in 0u32.. {
        let started = Instant::now();
        if frame % ASK_EVERY == 0 {
            if !still_newest() {
                std::process::exit(0);
            }
            let (Some(times), Some(playing)) = (aimp.times().filter(|times| times.playing), aimp::file_name()) else { break };
            if playing != path {
                let opened = file::Song::open(Path::new(&playing)).inspect_err(cannot_read).ok();
                song = opened.map(|song| {
                    let bars = Bars::new(song.sample_rate);
                    (song, bars)
                });
                path = playing;
            }
            (position, asked) = (times.position_ms as f64 / 1000.0, Instant::now());
        }
        let now = position + asked.elapsed().as_secs_f64();
        let next = match &mut song {
            Some((song, bars)) => song.before(now, FFT_SIZE).map(|samples| bars.next(samples.as_deref())),
            None => Ok(silence.clone()),
        };
        match next {
            Ok(next) => {
                if !lifetime::print_if_changed(last, next) {
                    std::process::exit(0);
                }
            }
            Err(error) => {
                cannot_read(&error);
                song = None;
            }
        }
        std::thread::sleep(FRAME.saturating_sub(started.elapsed()));
    }
    // Stopped, or a radio station, which has no file.
    lifetime::print_if_changed(last, silence);
    std::thread::sleep(Duration::from_secs(1));
}

fn cannot_read(error: &windows::core::Error) {
    crate::log::error(&format!("audio watch: {error}"));
}

fn open(app: Option<&str>) -> windows::core::Result<wasapi::Loopback> {
    let Some(app) = app else { return wasapi::Loopback::speakers() };
    // The app's sound only. No session yet (nothing played since it started): wait for one,
    // showing nothing rather than the other apps.
    let pid = crate::volume::pids_of(app).into_iter().next();
    match pid {
        Some(pid) => wasapi::Loopback::process(pid),
        None => Err(windows::core::Error::new(windows::core::HRESULT(1), "no sound from this app yet")),
    }
}

fn capture(app: Option<&str>, last: &mut String) -> windows::core::Result<()> {
    let mut loopback = match open(app) {
        Ok(loopback) => loopback,
        // S_FALSE-like "not yet": quietly try again in a second.
        Err(error) if error.code().0 == 1 => return Ok(()),
        Err(error) => return Err(error),
    };
    let mut ring = vec![0.0f32; FFT_SIZE];
    let mut bars = Bars::new(loopback.sample_rate);
    let mut quiet_since: Option<Instant> = None;
    let mut frame = 0u32;
    loop {
        let started = Instant::now();
        // About once a second: a newer `audio watch` took over, stop.
        frame = frame.wrapping_add(1);
        if frame % 30 == 0 && !still_newest() {
            std::process::exit(0);
        }
        let got = loopback.read(&mut ring)?;
        if got {
            quiet_since = None;
        } else {
            quiet_since.get_or_insert_with(Instant::now);
        }
        // Silent for long: the app may play from another process now (browsers do).
        if app.is_some() && quiet_since.is_some_and(|t| t.elapsed() > Duration::from_secs(5)) {
            return Ok(());
        }
        // Silent for a while: let the bars fall, then print nothing more.
        let is_quiet = quiet_since.is_some_and(|t| t.elapsed() > Duration::from_millis(300));
        if !lifetime::print_if_changed(last, bars.next((!is_quiet).then_some(&ring))) {
            std::process::exit(0);
        }
        std::thread::sleep(FRAME.saturating_sub(started.elapsed()));
    }
}

/// The WASAPI calls.
mod wasapi {
    use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
    use windows::Win32::Media::Audio::{
        AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
        AUDCLNT_STREAMFLAGS_EVENTCALLBACK, AUDCLNT_STREAMFLAGS_LOOPBACK, AUDIOCLIENT_ACTIVATION_PARAMS,
        AUDIOCLIENT_ACTIVATION_PARAMS_0, AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS,
        ActivateAudioInterfaceAsync, IActivateAudioInterfaceAsyncOperation, IActivateAudioInterfaceCompletionHandler,
        IActivateAudioInterfaceCompletionHandler_Impl, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
        MMDeviceEnumerator, PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE, VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
        WAVEFORMATEX, WAVEFORMATEXTENSIBLE, eConsole, eRender,
    };
    use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree};
    use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForSingleObject};
    use windows::core::{GUID, IUnknown, Interface, Ref, Result, implement};

    const WAVE_FORMAT_PCM: u16 = 1;
    const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
    const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
    const SUBTYPE_IEEE_FLOAT: GUID = GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
    /// Shared-mode buffer: 200 ms, in 100-ns units.
    const BUFFER: i64 = 2_000_000;

    #[derive(Clone, Copy)]
    enum Sample {
        F32,
        I16,
    }

    pub struct Loopback {
        client: IAudioClient,
        capture: IAudioCaptureClient,
        channels: usize,
        sample: Sample,
        pub sample_rate: u32,
    }

    /// PROPVARIANT holding a BLOB (VT_BLOB = 65), laid out by hand: the activation parameters
    /// travel to Windows this way.
    #[repr(C)]
    struct BlobVariant {
        vt: u16,
        reserved: [u16; 3],
        size: u32,
        data: *const u8,
        _pad: usize,
    }

    /// Windows calls this when the app's audio is ready; we only wake the waiting thread.
    /// The event handle is kept as a number: COM objects must be Send + Sync, a raw HANDLE is
    /// neither (an event handle may be used from any thread).
    #[implement(IActivateAudioInterfaceCompletionHandler)]
    struct Done(isize);

    impl IActivateAudioInterfaceCompletionHandler_Impl for Done_Impl {
        fn ActivateCompleted(&self, _operation: Ref<IActivateAudioInterfaceAsyncOperation>) -> Result<()> {
            unsafe { SetEvent(HANDLE(self.0 as *mut _)) }
        }
    }

    impl Loopback {
        /// One app's sound only (and its child processes'): process loopback.
        pub fn process(pid: u32) -> Result<Self> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let params = AUDIOCLIENT_ACTIVATION_PARAMS {
                    ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
                    Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
                        ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                            TargetProcessId: pid,
                            ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
                        },
                    },
                };
                let variant = BlobVariant {
                    vt: 65,
                    reserved: [0; 3],
                    size: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                    data: (&raw const params).cast(),
                    _pad: 0,
                };
                let event = CreateEventW(None, false, false, None)?;
                let handler: IActivateAudioInterfaceCompletionHandler = Done(event.0 as isize).into();
                let operation = ActivateAudioInterfaceAsync(
                    VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
                    &IAudioClient::IID,
                    Some((&raw const variant).cast()),
                    &handler,
                )?;
                let waited = WaitForSingleObject(event, 3000);
                let _ = CloseHandle(event);
                if waited != WAIT_OBJECT_0 {
                    return Err(windows::core::Error::new(windows::core::HRESULT(-1), "process loopback timed out"));
                }
                let mut result = windows::core::HRESULT(0);
                let mut unknown: Option<IUnknown> = None;
                operation.GetActivateResult(&mut result, &mut unknown)?;
                result.ok()?;
                let client: IAudioClient = unknown.ok_or_else(|| windows::core::Error::from_hresult(windows::core::HRESULT(-1)))?.cast()?;

                // Process loopback has no mix format to ask for: we pick one, Windows converts.
                let format = WAVEFORMATEX {
                    wFormatTag: WAVE_FORMAT_IEEE_FLOAT,
                    nChannels: 2,
                    nSamplesPerSec: 48_000,
                    nAvgBytesPerSec: 48_000 * 8,
                    nBlockAlign: 8,
                    wBitsPerSample: 32,
                    cbSize: 0,
                };
                client.Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
                    BUFFER,
                    0,
                    &format,
                    None,
                )?;
                // Event mode is required here; we still read on our own clock.
                let ready = CreateEventW(None, false, false, None)?;
                client.SetEventHandle(ready)?;
                let capture: IAudioCaptureClient = client.GetService()?;
                client.Start()?;
                Ok(Loopback { client, capture, channels: 2, sample: Sample::F32, sample_rate: 48_000 })
            }
        }

        /// Everything the default speakers play.
        pub fn speakers() -> Result<Self> {
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
                let speakers = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
                let client: IAudioClient = speakers.Activate(CLSCTX_ALL, None)?;
                let format = client.GetMixFormat()?;
                let info: WAVEFORMATEX = *format;
                let float = match info.wFormatTag {
                    WAVE_FORMAT_IEEE_FLOAT => true,
                    WAVE_FORMAT_EXTENSIBLE => {
                        let extensible = *(format as *const WAVEFORMATEXTENSIBLE);
                        let sub = extensible.SubFormat;
                        sub == SUBTYPE_IEEE_FLOAT
                    }
                    _ => false,
                };
                let sample = match (float, info.wBitsPerSample) {
                    (true, 32) => Sample::F32,
                    (false, 16) if info.wFormatTag == WAVE_FORMAT_PCM || info.wFormatTag == WAVE_FORMAT_EXTENSIBLE => Sample::I16,
                    _ => {
                        CoTaskMemFree(Some(format.cast()));
                        return Err(windows::core::Error::new(windows::core::HRESULT(-1), "unsupported mix format"));
                    }
                };
                let result = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, BUFFER, 0, format, None);
                let channels = usize::from(info.nChannels.max(1));
                let sample_rate = info.nSamplesPerSec;
                CoTaskMemFree(Some(format.cast()));
                result?;
                let capture: IAudioCaptureClient = client.GetService()?;
                client.Start()?;
                Ok(Loopback { client, capture, channels, sample, sample_rate })
            }
        }

        /// Appends what arrived since the last call to `ring` (mono, oldest first, fixed
        /// length). False when nothing (or only silence) arrived.
        pub fn read(&mut self, ring: &mut Vec<f32>) -> Result<bool> {
            let mut got = false;
            unsafe {
                while self.capture.GetNextPacketSize()? > 0 {
                    let mut data = std::ptr::null_mut();
                    let mut frames = 0u32;
                    let mut flags = 0u32;
                    self.capture.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                    let frames_len = frames as usize;
                    let silent = flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0;
                    let mut mono = Vec::with_capacity(frames_len);
                    for frame in 0..frames_len {
                        let mut sum = 0.0f32;
                        for channel in 0..self.channels {
                            let index = frame * self.channels + channel;
                            sum += if silent {
                                0.0
                            } else {
                                match self.sample {
                                    Sample::F32 => *(data as *const f32).add(index),
                                    Sample::I16 => f32::from(*(data as *const i16).add(index)) / 32768.0,
                                }
                            };
                        }
                        mono.push(sum / self.channels as f32);
                    }
                    self.capture.ReleaseBuffer(frames)?;
                    if !silent && mono.iter().any(|s| s.abs() > 1e-5) {
                        got = true;
                    }
                    let keep = ring.len();
                    ring.extend(mono);
                    let excess = ring.len() - keep;
                    ring.drain(..excess);
                }
            }
            Ok(got)
        }
    }

    impl Drop for Loopback {
        fn drop(&mut self) {
            unsafe {
                let _ = self.client.Stop();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(hz: f32, rate: f32, amplitude: f32) -> Vec<f32> {
        (0..FFT_SIZE).map(|i| amplitude * (2.0 * std::f32::consts::PI * hz * i as f32 / rate).sin()).collect()
    }

    #[test]
    fn fft_finds_a_sine_at_its_bin() {
        let n = 64;
        let mut re: Vec<f32> = (0..n).map(|i| (2.0 * std::f32::consts::PI * 5.0 * i as f32 / n as f32).cos()).collect();
        let mut im = vec![0.0; n];
        fft(&mut re, &mut im);
        let magnitude = |k: usize| (re[k] * re[k] + im[k] * im[k]).sqrt();
        assert!((magnitude(5) - 32.0).abs() < 0.01, "{}", magnitude(5));
        assert!(magnitude(4) < 0.01 && magnitude(6) < 0.01);
    }

    #[test]
    fn bands_cover_low_to_high_in_order() {
        let edges = band_edges(48_000.0);
        assert_eq!(edges.len(), BANDS + 1);
        assert!(edges.windows(2).all(|w| w[0] <= w[1]));
        assert_eq!(edges[0], 2); // 50 Hz at 23.4 Hz per bin
        assert!(edges[BANDS] < FFT_SIZE / 2);
    }

    #[test]
    fn a_bass_tone_lights_a_low_band_only() {
        let edges = band_edges(48_000.0);
        let db = spectrum(&sine(100.0, 48_000.0, 0.5), &edges);
        let loudest = db.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap().0;
        assert!(loudest < 5, "loudest band {loudest}: {db:?}");
        assert!((db[loudest] + 6.0).abs() < 1.5, "half scale is about -6 dB: {}", db[loudest]);
        let bars = Leveler::default().level(&db);
        assert_eq!(bars[loudest], 1.0);
        assert!(bars[BANDS - 1] < 0.2);
    }

    #[test]
    fn quiet_music_still_fills_the_bars() {
        let edges = band_edges(48_000.0);
        // -32 dB: a player at low volume.
        let bars = Leveler::default().level(&spectrum(&sine(1000.0, 48_000.0, 0.025), &edges));
        assert!(bars.iter().copied().fold(0.0, f32::max) > 0.95);
    }

    #[test]
    fn silence_stays_dark() {
        let edges = band_edges(48_000.0);
        let bars = Leveler::default().level(&spectrum(&vec![0.0; FFT_SIZE], &edges));
        assert!(bars.iter().all(|&v| v == 0.0));
    }

    #[test]
    fn bars_rise_at_once_and_fall_slowly() {
        let mut shown = vec![0.0, 1.0];
        smooth(&mut shown, &[0.8, 0.0]);
        assert_eq!(shown, [0.8, 1.0 - FALL]);
    }
}
