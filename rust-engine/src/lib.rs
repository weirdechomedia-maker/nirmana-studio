use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;
use std::slice;

const REGION_EPS: f64 = 0.05;
const GAP_CLOSE_MM: f64 = 0.55;
const SNAP_SCALE: f64 = 20.0;

#[no_mangle]
pub extern "C" fn engine_version() -> u32 {
    4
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

#[derive(Clone, Copy)]
struct Seg {
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
}

#[inline]
fn project_param(px: f64, py: f64, s: &Seg) -> f64 {
    let dx = s.x2 - s.x1;
    let dy = s.y2 - s.y1;
    let len_sq = dx * dx + dy * dy;
    if len_sq < 1e-12 {
        return 0.0;
    }
    ((px - s.x1) * dx + (py - s.y1) * dy) / len_sq
}

#[inline]
fn point_to_seg_dist(px: f64, py: f64, s: &Seg) -> f64 {
    let t = project_param(px, py, s).clamp(0.0, 1.0);
    let qx = s.x1 + t * (s.x2 - s.x1);
    let qy = s.y1 + t * (s.y2 - s.y1);
    (px - qx).hypot(py - qy)
}

fn heal_micro_gaps(segs: &mut [Seg]) {
    let n = segs.len();
    if n < 2 {
        return;
    }
    // Precompute AABBs and sort indices by min_x for O(N log N) sweep
    let mut order: Vec<(f64, f64, f64, f64, usize)> = Vec::with_capacity(n);
    for (idx, s) in segs.iter().enumerate() {
        order.push((
            s.x1.min(s.x2) - GAP_CLOSE_MM,
            s.x1.max(s.x2) + GAP_CLOSE_MM,
            s.y1.min(s.y2) - GAP_CLOSE_MM,
            s.y1.max(s.y2) + GAP_CLOSE_MM,
            idx,
        ));
    }
    order.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));

    for i in 0..n {
        let ends = [(segs[i].x1, segs[i].y1), (segs[i].x2, segs[i].y2)];
        for (ea, &(px, py)) in ends.iter().enumerate() {
            let mut best_dist = GAP_CLOSE_MM;
            let mut best_dist_sq = best_dist * best_dist;
            let mut snap_x = px;
            let mut snap_y = py;
            let mut snapped = false;

            // Binary search first segment whose max_x >= px - GAP_CLOSE_MM isn't monotonic,
            // so scan only segments with min_x <= px + GAP_CLOSE_MM
            for &(min_x, max_x, min_y, max_y, j) in &order {
                if min_x > px + best_dist {
                    break;
                }
                if j == i || max_x < px - best_dist || max_y < py - best_dist || min_y > py + best_dist {
                    continue;
                }
                let b = segs[j];
                let dx1 = px - b.x1;
                let dy1 = py - b.y1;
                let d1_sq = dx1 * dx1 + dy1 * dy1;
                if d1_sq > 1e-12 && d1_sq < best_dist_sq {
                    best_dist_sq = d1_sq;
                    best_dist = d1_sq.sqrt();
                    snap_x = b.x1;
                    snap_y = b.y1;
                    snapped = true;
                }
                let dx2 = px - b.x2;
                let dy2 = py - b.y2;
                let d2_sq = dx2 * dx2 + dy2 * dy2;
                if d2_sq > 1e-12 && d2_sq < best_dist_sq {
                    best_dist_sq = d2_sq;
                    best_dist = d2_sq.sqrt();
                    snap_x = b.x2;
                    snap_y = b.y2;
                    snapped = true;
                }
            }

            if !snapped {
                for &(min_x, max_x, min_y, max_y, j) in &order {
                    if min_x > px + best_dist {
                        break;
                    }
                    if j == i || max_x < px - best_dist || max_y < py - best_dist || min_y > py + best_dist {
                        continue;
                    }
                    let b = segs[j];
                    let t = project_param(px, py, &b).clamp(0.0, 1.0);
                    let qx = b.x1 + t * (b.x2 - b.x1);
                    let qy = b.y1 + t * (b.y2 - b.y1);
                    let dx = px - qx;
                    let dy = py - qy;
                    let d_sq = dx * dx + dy * dy;
                    if d_sq > 1e-12 && d_sq < best_dist_sq {
                        best_dist_sq = d_sq;
                        best_dist = d_sq.sqrt();
                        snap_x = qx;
                        snap_y = qy;
                        snapped = true;
                    }
                }
            }

            if snapped {
                if ea == 0 {
                    segs[i].x1 = snap_x;
                    segs[i].y1 = snap_y;
                } else {
                    segs[i].x2 = snap_x;
                    segs[i].y2 = snap_y;
                }
            }
        }
    }
}

fn signed_polygon_area(pts: &[(f64, f64)]) -> f64 {
    let n = pts.len();
    if n < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    let mut j = n - 1;
    for i in 0..n {
        sum += pts[j].0 * pts[i].1 - pts[i].0 * pts[j].1;
        j = i;
    }
    sum * 0.5
}

fn point_in_polygon(px: f64, py: f64, pts: &[(f64, f64)]) -> bool {
    let n = pts.len();
    if n < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let a = pts[i];
        let b = pts[j];
        let intersects = (a.1 > py) != (b.1 > py)
            && px < ((b.0 - a.0) * (py - a.1)) / (b.1 - a.1) + a.0;
        if intersects {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn simplify_collinear(pts: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let n = pts.len();
    if n <= 3 {
        return pts.to_vec();
    }
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let prev = pts[(i + n - 1) % n];
        let curr = pts[i];
        let next = pts[(i + 1) % n];
        let dx1 = curr.0 - prev.0;
        let dy1 = curr.1 - prev.1;
        let dx2 = next.0 - curr.0;
        let dy2 = next.1 - curr.1;
        let len1 = dx1.hypot(dy1);
        let len2 = dx2.hypot(dy2);
        if len1 < REGION_EPS || len2 < REGION_EPS {
            continue;
        }
        let cross = (dx1 * dy2 - dy1 * dx2).abs() / (len1 * len2);
        if cross > 1e-3 {
            out.push(curr);
        }
    }
    if out.len() >= 3 {
        out
    } else {
        pts.to_vec()
    }
}

/// Stage 3: Flood-Fill / Enclosed Region Detection via Planar Half-Edge Tracing
/// seg_ptr layout: [x1, y1, x2, y2, ...] (seg_count * 4 f64s)
/// out_ptr layout: [x0, y0, x1, y1, ...] (up to max_out_pts * 2 f64s)
/// Returns: number of vertices written (0 = no enclosed region, u32::MAX = output buffer too small)
#[no_mangle]
pub extern "C" fn find_enclosed_region_wasm(
    seg_ptr: *const f64,
    seg_count: usize,
    click_x: f64,
    click_y: f64,
    out_ptr: *mut f64,
    max_out_pts: usize,
) -> usize {
    if seg_ptr.is_null() || out_ptr.is_null() || seg_count < 3 || max_out_pts < 3 {
        return 0;
    }

    let raw_in = unsafe { slice::from_raw_parts(seg_ptr, seg_count * 4) };
    let mut segs: Vec<Seg> = Vec::with_capacity(seg_count);
    for i in 0..seg_count {
        let base = i * 4;
        segs.push(Seg {
            x1: raw_in[base],
            y1: raw_in[base + 1],
            x2: raw_in[base + 2],
            y2: raw_in[base + 3],
        });
    }

    heal_micro_gaps(&mut segs);

    segs.sort_by(|a, b| {
        let min_a = a.x1.min(a.x2);
        let min_b = b.x1.min(b.x2);
        min_a.partial_cmp(&min_b).unwrap_or(std::cmp::Ordering::Equal)
    });

    let n = segs.len();
    let mut boxes: Vec<(f64, f64, f64, f64)> = Vec::with_capacity(n);
    for s in &segs {
        boxes.push((
            s.x1.min(s.x2) - REGION_EPS,
            s.x1.max(s.x2) + REGION_EPS,
            s.y1.min(s.y2) - REGION_EPS,
            s.y1.max(s.y2) + REGION_EPS,
        ));
    }

    let mut splits: Vec<Vec<f64>> = vec![vec![0.0, 1.0]; n];
    for i in 0..n {
        let a = segs[i];
        let ba = boxes[i];
        let ax = a.x2 - a.x1;
        let ay = a.y2 - a.y1;
        let a_len = ax.hypot(ay).max(1e-6);

        for j in (i + 1)..n {
            let bb = boxes[j];
            if bb.0 > ba.1 {
                break;
            }
            if ba.3 < bb.2 || bb.3 < ba.2 {
                continue;
            }
            let b = segs[j];
            let bx = b.x2 - b.x1;
            let by = b.y2 - b.y1;
            let denom = ax * by - ay * bx;

            if denom.abs() > 1e-8 {
                let dx = b.x1 - a.x1;
                let dy = b.y1 - a.y1;
                let t = (dx * by - dy * bx) / denom;
                let u = (dx * ay - dy * ax) / denom;

                let t_tol = REGION_EPS / a_len;
                let u_tol = REGION_EPS / bx.hypot(by).max(1e-6);

                if t >= -t_tol && t <= 1.0 + t_tol && u >= -u_tol && u <= 1.0 + u_tol {
                    let tc = t.clamp(0.0, 1.0);
                    let uc = u.clamp(0.0, 1.0);
                    if tc > 1e-5 && tc < 1.0 - 1e-5 {
                        splits[i].push(tc);
                    }
                    if uc > 1e-5 && uc < 1.0 - 1e-5 {
                        splits[j].push(uc);
                    }
                }
            } else {
                for &(px, py) in &[(b.x1, b.y1), (b.x2, b.y2)] {
                    if point_to_seg_dist(px, py, &a) <= REGION_EPS {
                        let t = project_param(px, py, &a);
                        if t > 1e-5 && t < 1.0 - 1e-5 {
                            splits[i].push(t);
                        }
                    }
                }
                for &(px, py) in &[(a.x1, a.y1), (a.x2, a.y2)] {
                    if point_to_seg_dist(px, py, &b) <= REGION_EPS {
                        let u = project_param(px, py, &b);
                        if u > 1e-5 && u < 1.0 - 1e-5 {
                            splits[j].push(u);
                        }
                    }
                }
            }
        }
    }

    let mut vertex_map: HashMap<(i64, i64), usize> = HashMap::with_capacity(n * 2);
    let mut vertices: Vec<(f64, f64)> = Vec::with_capacity(n * 2);
    let mut edge_keys: HashSet<(usize, usize)> = HashSet::with_capacity(n * 2);
    let mut adj: Vec<Vec<usize>> = Vec::with_capacity(n * 2);

    let mut get_vertex_id = |x: f64, y: f64| -> usize {
        let qx = (x * SNAP_SCALE).round() as i64;
        let qy = (y * SNAP_SCALE).round() as i64;
        if let Some(&id) = vertex_map.get(&(qx, qy)) {
            id
        } else {
            let id = vertices.len();
            vertex_map.insert((qx, qy), id);
            vertices.push((qx as f64 / SNAP_SCALE, qy as f64 / SNAP_SCALE));
            id
        }
    };

    for i in 0..n {
        let s = segs[i];
        let ts = &mut splits[i];
        ts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let mut uniq: Vec<f64> = Vec::with_capacity(ts.len());
        uniq.push(ts[0]);
        for &val in ts.iter().skip(1) {
            if val - *uniq.last().unwrap() > 1e-5 {
                uniq.push(val);
            }
        }
        for k in 0..(uniq.len().saturating_sub(1)) {
            let t0 = uniq[k];
            let t1 = uniq[k + 1];
            let u = get_vertex_id(s.x1 + t0 * (s.x2 - s.x1), s.y1 + t0 * (s.y2 - s.y1));
            let v = get_vertex_id(s.x1 + t1 * (s.x2 - s.x1), s.y1 + t1 * (s.y2 - s.y1));
            if u == v {
                continue;
            }
            let key = if u < v { (u, v) } else { (v, u) };
            if edge_keys.insert(key) {
                let need = u.max(v) + 1;
                if adj.len() < need {
                    adj.resize_with(need, Vec::new);
                }
                adj[u].push(v);
                adj[v].push(u);
            }
        }
    }

    for u in 0..adj.len() {
        let pu = vertices[u];
        adj[u].sort_by(|&va, &vb| {
            let pa = vertices[va];
            let pb = vertices[vb];
            let ang_a = (pa.1 - pu.1).atan2(pa.0 - pu.0);
            let ang_b = (pb.1 - pu.1).atan2(pb.0 - pu.0);
            ang_a.partial_cmp(&ang_b).unwrap_or(std::cmp::Ordering::Equal)
        });
    }

    let mut visited: HashSet<(usize, usize)> = HashSet::with_capacity(edge_keys.len() * 2);
    let mut best_face: Option<Vec<(f64, f64)>> = None;
    let mut best_area = f64::INFINITY;
    let max_steps = edge_keys.len() * 2 + 4;

    for u0 in 0..adj.len() {
        for &v0 in &adj[u0] {
            if visited.contains(&(u0, v0)) {
                continue;
            }
            let mut face_ids: Vec<usize> = Vec::new();
            let mut u = u0;
            let mut v = v0;
            let mut steps = 0;

            while steps < max_steps {
                if !visited.insert((u, v)) {
                    break;
                }
                face_ids.push(u);
                let neighbors = &adj[v];
                if let Some(back_idx) = neighbors.iter().position(|&x| x == u) {
                    let next_v = neighbors[(back_idx + neighbors.len() - 1) % neighbors.len()];
                    u = v;
                    v = next_v;
                    steps += 1;
                    if u == u0 && v == v0 {
                        break;
                    }
                } else {
                    break;
                }
            }

            if face_ids.len() < 3 || u != u0 || v != v0 {
                continue;
            }

            let poly: Vec<(f64, f64)> = face_ids.iter().map(|&id| vertices[id]).collect();
            let signed_area = signed_polygon_area(&poly);
            if signed_area <= 0.05 {
                continue;
            }
            if signed_area < best_area && point_in_polygon(click_x, click_y, &poly) {
                best_area = signed_area;
                best_face = Some(simplify_collinear(&poly));
            }
        }
    }

    if let Some(face) = best_face {
        if face.len() > max_out_pts {
            return u32::MAX as usize;
        }
        let out = unsafe { slice::from_raw_parts_mut(out_ptr, face.len() * 2) };
        for (i, &(x, y)) in face.iter().enumerate() {
            out[i * 2] = x;
            out[i * 2 + 1] = y;
        }
        face.len()
    } else {
        0
    }
}

/// Stage 4: Fast O(N^2) with AABB early-out nearest structural vertex finder for Auto-Hatch Fan
/// seg_ptr layout: [x1, y1, x2, y2, ...] (seg_count * 4 f64s)
/// out_ptr layout: [vx, vy] (2 f64s)
/// Returns: 1 if found, 0 if empty
#[no_mangle]
pub extern "C" fn nearest_structural_vertex_wasm(
    seg_ptr: *const f64,
    seg_count: usize,
    tap_x: f64,
    tap_y: f64,
    out_ptr: *mut f64,
) -> u32 {
    if seg_ptr.is_null() || out_ptr.is_null() || seg_count == 0 {
        return 0;
    }
    let raw = unsafe { slice::from_raw_parts(seg_ptr, seg_count * 4) };
    let mut best_dist_sq = f64::INFINITY;
    let mut best_x = 0.0;
    let mut best_y = 0.0;
    let mut found = false;

    let mut check_pt = |px: f64, py: f64| {
        let dx = px - tap_x;
        let dy = py - tap_y;
        let d2 = dx * dx + dy * dy;
        if d2 < best_dist_sq {
            best_dist_sq = d2;
            best_x = px;
            best_y = py;
            found = true;
        }
    };

    for i in 0..seg_count {
        let b1 = i * 4;
        let ax1 = raw[b1];
        let ay1 = raw[b1 + 1];
        let bx1 = raw[b1 + 2];
        let by1 = raw[b1 + 3];
        check_pt(ax1, ay1);
        check_pt(bx1, by1);

        let min_x1 = ax1.min(bx1) - 0.1;
        let max_x1 = ax1.max(bx1) + 0.1;
        let min_y1 = ay1.min(by1) - 0.1;
        let max_y1 = ay1.max(by1) + 0.1;
        let a1 = by1 - ay1;
        let b_1 = ax1 - bx1;
        let c1 = a1 * ax1 + b_1 * ay1;

        for j in (i + 1)..seg_count {
            let b2 = j * 4;
            let ax2 = raw[b2];
            let ay2 = raw[b2 + 1];
            let bx2 = raw[b2 + 2];
            let by2 = raw[b2 + 3];

            if max_x1 < ax2.min(bx2) - 0.1
                || ax2.max(bx2) + 0.1 < min_x1
                || max_y1 < ay2.min(by2) - 0.1
                || ay2.max(by2) + 0.1 < min_y1
            {
                continue;
            }

            let a2 = by2 - ay2;
            let b_2 = ax2 - bx2;
            let c2 = a2 * ax2 + b_2 * ay2;
            let det = a1 * b_2 - a2 * b_1;
            if det.abs() < 1e-5 {
                continue;
            }
            let ix = (b_2 * c1 - b_1 * c2) / det;
            let iy = (a1 * c2 - a2 * c1) / det;
            if ix >= min_x1
                && ix <= max_x1
                && iy >= min_y1
                && iy <= max_y1
                && ix >= ax2.min(bx2) - 0.1
                && ix <= ax2.max(bx2) + 0.1
                && iy >= ay2.min(by2) - 0.1
                && iy <= ay2.max(by2) + 0.1
            {
                check_pt(ix, iy);
            }
        }
    }

    if found {
        let out = unsafe { slice::from_raw_parts_mut(out_ptr, 2) };
        out[0] = best_x;
        out[1] = best_y;
        1
    } else {
        0
    }
}

/// Stage 4: Fast Raycasting for Auto-Curve & Auto-Hatch
/// seg_ptr layout: [x1, y1, x2, y2, ...] (seg_count * 4 f64s)
/// out_ptr layout: [best_t, hit_x, hit_y, seg_index as f64] (4 f64s)
/// Returns: 1 if hit, 0 if no hit
#[no_mangle]
pub extern "C" fn cast_ray_nearest_wasm(
    seg_ptr: *const f64,
    seg_count: usize,
    origin_x: f64,
    origin_y: f64,
    ux: f64,
    uy: f64,
    out_ptr: *mut f64,
) -> u32 {
    if seg_ptr.is_null() || out_ptr.is_null() || seg_count == 0 {
        return 0;
    }
    let raw = unsafe { slice::from_raw_parts(seg_ptr, seg_count * 4) };
    let mut best_t = f64::INFINITY;
    let mut best_idx = 0usize;
    let mut hit = false;

    for i in 0..seg_count {
        let base = i * 4;
        let ax = raw[base];
        let ay = raw[base + 1];
        let bx = raw[base + 2];
        let by = raw[base + 3];
        let sx = bx - ax;
        let sy = by - ay;
        let denom = ux * sy - uy * sx;
        if denom.abs() < 1e-6 {
            continue;
        }
        let qx = ax - origin_x;
        let qy = ay - origin_y;
        let t = (qx * sy - qy * sx) / denom;
        let u = (qx * uy - qy * ux) / denom;
        if t > 0.4 && u >= -0.002 && u <= 1.002 && t < best_t {
            best_t = t;
            best_idx = i;
            hit = true;
        }
    }

    if hit {
        let out = unsafe { slice::from_raw_parts_mut(out_ptr, 4) };
        out[0] = best_t;
        out[1] = origin_x + ux * best_t;
        out[2] = origin_y + uy * best_t;
        out[3] = best_idx as f64;
        1
    } else {
        0
    }
}
