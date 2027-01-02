//! The sound of a song, read from its file: for a player that Windows cannot hear, like AIMP
//! through ASIO, which goes straight to the audio interface. Windows' own decoders read it (Media
//! Foundation: MP3, FLAC, WAV, M4A, WMA, ...), a little ahead of where the player is.

use std::collections::VecDeque;
use std::path::Path;

use windows::Win32::Foundation::E_NOTIMPL;
use windows::Win32::Media::MediaFoundation::{
    IMFSourceReader, MF_MT_AUDIO_NUM_CHANNELS, MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_SOURCE_READER_ALL_STREAMS,
    MF_SOURCE_READER_FIRST_AUDIO_STREAM, MF_SOURCE_READERF_ENDOFSTREAM, MFAudioFormat_Float, MFMediaType_Audio,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::core::{Error, GUID, Result};

use super::decoders;

const AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
/// Windows counts time in these.
const TICKS: f64 = 10_000_000.0;
/// Further ahead than this, looking it up is quicker than reading on to it.
const AHEAD_S: f64 = 2.0;
/// Looked up this much earlier: a decoder starts at a packet, and for FLAC that can be far off.
const EARLY_S: f64 = 1.5;
/// Kept behind, as a player's clock may step back a little.
const BEHIND: usize = 12_000;
/// A file with this many empty answers in a row is broken.
const MAX_READS: usize = 500;

/// A piece of a song: one channel, and where its first sample is, counted from the start.
#[derive(Default)]
struct Tape {
    samples: VecDeque<f32>,
    start: i64,
}

impl Tape {
    fn end(&self) -> i64 {
        self.start + self.samples.len() as i64
    }

    /// Adds what comes at `at`. A decoder rounds its times, so a few samples off is still next.
    fn add(&mut self, at: i64, samples: impl Iterator<Item = f32>) {
        if self.samples.is_empty() || (at - self.end()).abs() > 64 {
            self.samples.clear();
            self.start = at;
        }
        self.samples.extend(samples);
    }

    /// The `length` samples before `to`, and forgets what is long past.
    fn before(&mut self, to: i64, length: usize) -> Option<Vec<f32>> {
        let from = to - length as i64;
        if from < self.start || to > self.end() {
            return None;
        }
        let past = ((from - self.start) as usize).saturating_sub(BEHIND);
        self.samples.drain(..past);
        self.start += past as i64;
        Some(self.samples.iter().skip((from - self.start) as usize).take(length).copied().collect())
    }
}

pub struct Song {
    reader: IMFSourceReader,
    pub sample_rate: u32,
    channels: usize,
    tape: Tape,
}

impl Song {
    pub fn open(path: &Path) -> Result<Song> {
        // SAFETY: COM is started first on this thread. The reader only gets its own objects.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let decoders = decoders::find().ok_or_else(|| Error::new(E_NOTIMPL, "this Windows has no Media Foundation"))?;
            let reader = decoders.reader(path)?;
            // Not its cover, which counts as a video.
            reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false)?;
            reader.SetStreamSelection(AUDIO, true)?;
            let wanted = decoders.media_type()?;
            wanted.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
            wanted.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float)?;
            reader.SetCurrentMediaType(AUDIO, None, &wanted)?;
            let given = reader.GetCurrentMediaType(AUDIO)?;
            let sample_rate = given.GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND)?;
            let channels = given.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS)?.max(1) as usize;
            Ok(Song { reader, sample_rate, channels, tape: Tape::default() })
        }
    }

    /// The last `length` samples at this moment of the song; None where it has none.
    pub fn before(&mut self, seconds: f64, length: usize) -> Result<Option<Vec<f32>>> {
        let rate = f64::from(self.sample_rate);
        let to = (seconds * rate) as i64;
        let from = to - length as i64;
        if from < 0 {
            return Ok(None);
        }
        if from < self.tape.start || to > self.tape.end() + (AHEAD_S * rate) as i64 {
            // Past the end, for a moment, while the song changes: there is nothing to go to.
            if self.go_to((from as f64 / rate - EARLY_S).max(0.0)).is_err() {
                return Ok(None);
            }
        }
        let mut reads = 0;
        while self.tape.end() < to {
            reads += 1;
            if !self.read()? || reads > MAX_READS {
                return Ok(None);
            }
        }
        Ok(self.tape.before(to, length))
    }

    fn go_to(&mut self, seconds: f64) -> Result<()> {
        self.tape = Tape { start: (seconds * f64::from(self.sample_rate)) as i64, ..Tape::default() };
        // SAFETY: an empty GUID means that the time is in ticks.
        unsafe { self.reader.SetCurrentPosition(&GUID::zeroed(), &PROPVARIANT::from((seconds * TICKS) as i64)) }
    }

    /// The next packet. False at the end.
    fn read(&mut self) -> Result<bool> {
        let (mut flags, mut time, mut sample) = (0u32, 0i64, None);
        // SAFETY: the buffer is locked while we read it, and holds as many bytes of f32 as it says
        // (the format that was asked for).
        unsafe {
            self.reader.ReadSample(AUDIO, 0, None, Some(&mut flags), Some(&mut time), Some(&mut sample))?;
            if let Some(sample) = sample {
                let buffer = sample.ConvertToContiguousBuffer()?;
                let (mut data, mut bytes) = (std::ptr::null_mut(), 0u32);
                buffer.Lock(&mut data, None, Some(&mut bytes))?;
                let samples = std::slice::from_raw_parts(data.cast::<f32>(), bytes as usize / size_of::<f32>());
                let at = (time as f64 / TICKS * f64::from(self.sample_rate)).round() as i64;
                let channels = self.channels as f32;
                self.tape.add(at, samples.chunks_exact(self.channels).map(|frame| frame.iter().sum::<f32>() / channels));
                buffer.Unlock()?;
            }
        }
        Ok(flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 == 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tape_joins_packets_and_starts_over_after_a_jump() {
        let mut tape = Tape::default();
        tape.add(100, [1.0, 2.0, 3.0].into_iter());
        tape.add(104, [4.0, 5.0].into_iter()); // one off: still the next packet
        assert_eq!(tape.before(105, 4), Some(vec![2.0, 3.0, 4.0, 5.0]));
        assert_eq!((tape.before(106, 2), tape.before(101, 2)), (None, None));
        tape.add(9_000, [7.0, 8.0].into_iter());
        assert_eq!((tape.start, tape.before(9_002, 2)), (9_000, Some(vec![7.0, 8.0])));
    }

    /// Two seconds: 200 Hz, then 2000 Hz. Forward, and back again.
    #[test]
    fn hears_a_file_where_the_player_is() {
        if decoders::find().is_none() {
            return println!("not tested: this Windows has no Media Foundation");
        }
        let path = std::env::temp_dir().join(format!("windland-song-{}.wav", std::process::id()));
        std::fs::write(&path, wav(44_100, 2.0, |t| if t < 1.0 { 200.0 } else { 2000.0 })).unwrap();
        let mut song = Song::open(&path).unwrap();
        assert_eq!(song.sample_rate, 44_100);
        let edges = super::super::band_edges(44_100.0);
        let mut loudest = |seconds: f64| {
            let samples = song.before(seconds, 2048).unwrap()?;
            let db = super::super::spectrum(&samples, &edges);
            (0..db.len()).max_by(|a, b| db[*a].total_cmp(&db[*b]))
        };
        let (low, high) = (loudest(0.5).unwrap(), loudest(1.5).unwrap());
        assert!(low < 8 && high > 12, "{low} {high}");
        assert_eq!((loudest(1.53), loudest(0.4)), (Some(high), Some(low)));
        assert_eq!((loudest(0.01), loudest(5.0)), (None, None));
        drop(song);
        std::fs::remove_file(path).unwrap();
    }

    /// 16 bits, two channels.
    fn wav(rate: u32, seconds: f32, hz: impl Fn(f32) -> f32) -> Vec<u8> {
        let mut phase = 0.0f32;
        let samples = (0..(rate as f32 * seconds) as u32).flat_map(|n| {
            phase += 2.0 * std::f32::consts::PI * hz(n as f32 / rate as f32) / rate as f32;
            let value = (phase.sin() * 12_000.0) as i16;
            [value, value]
        });
        let data: Vec<u8> = samples.flat_map(i16::to_le_bytes).collect();
        let mut file = Vec::new();
        file.extend(b"RIFF");
        file.extend((36 + data.len() as u32).to_le_bytes());
        file.extend(b"WAVEfmt ");
        for (number, size) in [(16, 4), (1, 2), (2, 2), (rate, 4), (rate * 4, 4), (4, 2), (16, 2)] {
            file.extend(&number.to_le_bytes()[..size]);
        }
        file.extend(b"data");
        file.extend((data.len() as u32).to_le_bytes());
        file.extend(data);
        file
    }
}
