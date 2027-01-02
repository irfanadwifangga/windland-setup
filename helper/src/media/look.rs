//! Whether two pictures show the same, maybe in two sizes: a browser hands out every cover twice, the
//! second time smaller. Only for PNG, which is what browsers hand out.

const GRID: usize = 4;
/// Of 255, on average. Two sizes of one cover were 2 apart, two covers 25.
const ALIKE: u32 = 6;

/// What is left of a picture on a grid of 4 x 4.
#[derive(Debug, Clone)]
pub struct Look {
    pub width: u32,
    colors: [[u32; 3]; GRID * GRID],
}

impl Look {
    pub fn of(picture: &[u8]) -> Option<Self> {
        let mut decoder = png::Decoder::new(std::io::Cursor::new(picture));
        decoder.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = decoder.read_info().ok()?;
        let mut pixels = vec![0; reader.output_buffer_size()?];
        let info = reader.next_frame(&mut pixels).ok()?;
        let (width, height, samples) = (info.width as usize, info.height as usize, info.color_type.samples());

        let mut sums = [[0u32; 3]; GRID * GRID];
        let mut counts = [0u32; GRID * GRID];
        for (i, pixel) in pixels.chunks_exact(samples).take(width * height).enumerate() {
            let cell = (i / width) * GRID / height * GRID + (i % width) * GRID / width;
            counts[cell] += 1;
            for (c, sum) in sums[cell].iter_mut().enumerate() {
                // Grey has one value for all three.
                *sum += u32::from(pixel[if samples < 3 { 0 } else { c }]);
            }
        }
        let colors = std::array::from_fn(|cell| sums[cell].map(|sum| sum / counts[cell].max(1)));
        Some(Self { width: info.width, colors })
    }

    pub fn is_like(&self, other: &Self) -> bool {
        let pairs = self.colors.iter().flatten().zip(other.colors.iter().flatten());
        pairs.map(|(a, b)| a.abs_diff(*b)).sum::<u32>() <= ALIKE * (GRID * GRID * 3) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Stripes and a slope, turned by `turn`.
    fn picture(width: u32, turn: f64) -> Vec<u8> {
        let mut png = Vec::new();
        let mut encoder = png::Encoder::new(&mut png, width, width);
        encoder.set_color(png::ColorType::Rgb);
        let at = |i: u32| f64::from(i) / f64::from(width);
        let color = |x: f64, y: f64| [x * 255.0, ((x * 9.0 + turn).sin() + 1.0) * 127.0, (y * turn).fract() * 255.0].map(|c| c as u8);
        let pixels: Vec<u8> = (0..width * width).flat_map(|i| color(at(i % width), at(i / width))).collect();
        encoder.write_header().unwrap().write_image_data(&pixels).unwrap();
        png
    }

    #[test]
    fn knows_a_picture_in_another_size() {
        let (large, small) = (Look::of(&picture(150, 1.0)).unwrap(), Look::of(&picture(120, 1.0)).unwrap());
        assert!(large.is_like(&small) && small.width < large.width);
        assert!(!large.is_like(&Look::of(&picture(150, 3.0)).unwrap()));
        assert!(Look::of(b"no picture").is_none());
    }
}
