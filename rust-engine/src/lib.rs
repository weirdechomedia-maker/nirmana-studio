use std::f64::consts::PI;
use std::slice;

#[no_mangle]
pub extern "C" fn engine_version() -> u32 {
    2
}

#[no_mangle]
pub extern "C" fn alloc_f64(len: usize) -> *mut f64 {
    let mut buf = vec![0.0_f64; len];
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
pub extern "C" fn free_f64(ptr: *mut f64, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    unsafe {
        let _ = Vec::from_raw_parts(ptr, len, len);
    }
}

/// mode: 0 = bulge, 1 = pinch, 2 = swirl
/// coords layout: [x0, y0, x1, y1, ...] (total f64 elements = point_count * 2)
#[no_mangle]
pub extern "C" fn distort_points_batch(
    ptr: *mut f64,
    point_count: usize,
    mode: u32,
    strength: f64,
    cx: f64,
    cy: f64,
    max_r: f64,
) {
    if ptr.is_null() || point_count == 0 || max_r <= 1e-6 {
        return;
    }
    let coords = unsafe { slice::from_raw_parts_mut(ptr, point_count * 2) };
    for i in 0..point_count {
        let idx = i * 2;
        let x = coords[idx];
        let y = coords[idx + 1];
        let dx = x - cx;
        let dy = y - cy;
        let dist = dx.hypot(dy);
        if dist < 1e-4 || dist >= max_r {
            continue;
        }
        let norm = dist / max_r;
        let falloff = (1.0 - norm) * (1.0 - norm);

        let (nx, ny) = if mode == 2 {
            let angle = strength * 1.65 * falloff;
            let cos_a = angle.cos();
            let sin_a = angle.sin();
            (cx + dx * cos_a - dy * sin_a, cy + dx * sin_a + dy * cos_a)
        } else {
            let factor = if mode == 0 {
                1.0 + strength * 0.55 * falloff
            } else {
                (1.0 - strength * 0.52 * falloff).max(0.25)
            };
            (cx + dx * factor, cy + dy * factor)
        };

        coords[idx] = (nx * 100.0).round() / 100.0;
        coords[idx + 1] = (ny * 100.0).round() / 100.0;
    }
}

/// mode: 0 = wave-h, 1 = wave-v, 2 = ripple, 3 = bulge, 4 = pinch, 5 = swirl
#[no_mangle]
pub extern "C" fn optical_deform_batch(
    ptr: *mut f64,
    point_count: usize,
    mode: u32,
    strength: f64,
    frequency: f64,
    canvas_w: f64,
    canvas_h: f64,
) {
    if ptr.is_null() || point_count == 0 {
        return;
    }
    let cx = canvas_w * 0.5;
    let cy = canvas_h * 0.5;
    let max_r = cx.hypot(cy).max(10.0);
    let amp = canvas_w.min(canvas_h) * 0.085 * strength;
    let safe_w = canvas_w.max(10.0);
    let safe_h = canvas_h.max(10.0);

    let coords = unsafe { slice::from_raw_parts_mut(ptr, point_count * 2) };
    for i in 0..point_count {
        let idx = i * 2;
        let x = coords[idx];
        let y = coords[idx + 1];
        let dx = x - cx;
        let dy = y - cy;
        let dist = dx.hypot(dy);
        let norm_r = (dist / max_r).min(1.0);

        let (nx, ny) = match mode {
            0 => {
                let phase = (y / safe_h) * PI * 2.0 * frequency;
                (x + phase.sin() * amp, y)
            }
            1 => {
                let phase = (x / safe_w) * PI * 2.0 * frequency;
                (x, y + phase.sin() * amp)
            }
            2 => {
                if dist < 1e-4 {
                    (x, y)
                } else {
                    let wave = (norm_r * PI * 2.0 * frequency).sin() * amp * (1.0 - norm_r * 0.35);
                    (x + (dx / dist) * wave, y + (dy / dist) * wave)
                }
            }
            3 => {
                let factor = 1.0 + strength * 0.52 * (norm_r * (PI * 0.5)).cos();
                (cx + dx * factor, cy + dy * factor)
            }
            4 => {
                let factor = (1.0 - strength * 0.48 * (norm_r * (PI * 0.5)).cos()).max(0.28);
                (cx + dx * factor, cy + dy * factor)
            }
            _ => {
                let angle = strength * 1.45 * (1.0 - norm_r) * (frequency * 0.55).max(0.75);
                let c = angle.cos();
                let s = angle.sin();
                (cx + dx * c - dy * s, cy + dx * s + dy * c)
            }
        };

        coords[idx] = (nx * 100.0).round() / 100.0;
        coords[idx + 1] = (ny * 100.0).round() / 100.0;
    }
}
