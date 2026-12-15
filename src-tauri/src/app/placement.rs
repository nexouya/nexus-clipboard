//! Pure physical-pixel geometry for launcher placement. Monitor origins may
//! be negative and must not be scaled a second time on mixed-DPI desktops.

pub(crate) fn launcher_bounds(
    area: (i32, i32, u32, u32),
    size: (f64, f64),
    scale: f64,
    cursor: Option<(f64, f64)>,
) -> (i32, i32, u32, u32) {
    let (left, top, work_w, work_h) = area;
    let scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    let margin = (16.0 * scale).round();
    let extent = |logical: f64, min: f64, available: u32| {
        (logical * scale).round().min((available as f64 - 2.0 * margin).max(min * scale))
    };
    let width = extent(size.0, 560.0, work_w);
    let height = extent(size.1, 360.0, work_h);
    let offset_x = (work_w as f64 - width).max(0.0);
    let offset_y = (work_h as f64 - height).max(0.0);
    let (x, y) = match cursor {
        Some((x, y)) => (x - left as f64, y - top as f64 + 24.0 * scale),
        None => (offset_x / 2.0, offset_y / 2.5),
    };
    let position = |origin: i32, desired: f64, space: f64| {
        let pad = margin.min(space / 2.0);
        origin.saturating_add(desired.clamp(pad, space - pad).round() as i32)
    };
    (
        position(left, x, offset_x),
        position(top, y, offset_y),
        width as u32,
        height as u32,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: (f64, f64) = (780.0, 520.0);

    #[test]
    fn centers_with_a_negative_monitor_origin_at_mixed_dpi() {
        assert_eq!(
            launcher_bounds((-2560, -100, 2560, 1400), SIZE, 1.5, None),
            (-1865, 148, 1170, 780),
        );
    }

    #[test]
    fn cursor_mode_keeps_the_launcher_inside_the_work_area() {
        let area = (1920, 0, 1920, 1040);
        assert_eq!(
            launcher_bounds(area, SIZE, 1.25, Some((3839.0, 1039.0))),
            (2845, 370, 975, 650),
        );
        assert_eq!(
            launcher_bounds(area, SIZE, 1.25, Some((1920.0, 0.0))),
            (1940, 30, 975, 650),
        );
    }

    #[test]
    fn small_work_area_reduces_size_without_invalid_clamp() {
        assert_eq!(
            launcher_bounds((0, 0, 700, 480), SIZE, 1.0, Some((699.0, 479.0))),
            (16, 16, 668, 448),
        );
        assert_eq!(launcher_bounds((0, 0, 0, 0), SIZE, 1.0, None), (0, 0, 560, 360));
    }
}
