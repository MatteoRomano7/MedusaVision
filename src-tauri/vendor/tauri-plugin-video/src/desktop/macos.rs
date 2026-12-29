#![cfg(target_os = "macos")]

use std::{
    cell::{Cell, RefCell},
    ffi::{c_void, CStr},
    ptr::NonNull,
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    time::Instant,
};

use libmpv2::{
    events::{mpv_event_id, Event},
    Mpv,
};
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{msg_send, MainThreadOnly};
use objc2_app_kit::{NSView, NSWindow, NSWindowOrderingMode};
use objc2_core_graphics::{
    CGBitmapInfo, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage, CGImageAlphaInfo,
    CGImageByteOrderInfo,
};
use objc2_foundation::{MainThreadMarker, NSNumber, NSPoint, NSRect, NSSize, NSString};
use objc2_quartz_core::kCAGravityResize;
use tauri::{AppHandle, Manager, Runtime};

use crate::{
    models::{
        NativeControlRequest, NativeLayoutRequest, NativeOpenRequest, NativePlaybackSnapshot,
        NativeSessionRequest, NativeTrackInfo, TrackKind,
    },
    Error, Result,
};

extern "C" {
    fn dispatch_async_f(
        queue: *mut c_void,
        context: *mut c_void,
        work: extern "C" fn(*mut c_void),
    );
    static _dispatch_main_q: c_void;
}

fn main_queue() -> *mut c_void {
    unsafe { (&_dispatch_main_q as *const c_void) as *mut c_void }
}

static REDRAW_PENDING: AtomicBool = AtomicBool::new(false);
static LAST_SURFACE: AtomicU64 = AtomicU64::new(0);

fn schedule_redraw() {
    if REDRAW_PENDING.swap(true, Ordering::AcqRel) {
        return;
    }
    extern "C" fn redraw_cb(_ctx: *mut c_void) {
        REDRAW_PENDING.store(false, Ordering::Release);
        PLAYER.with(|slot| {
            if let Ok(slot) = slot.try_borrow() {
                for player in slot.iter().filter(|player| !player.session_key.is_empty()) {
                    if let Err(error) = render_now(player) {
                        tracing::debug!(%error, "macOS mpv redraw failed");
                    }
                }
            }
        });
    }
    unsafe {
        dispatch_async_f(main_queue(), std::ptr::null_mut(), redraw_cb);
    }
}

extern "C" fn sw_update_callback(_ctx: *mut c_void) {
    schedule_redraw();
}

fn mpv_error_text(code: i32) -> String {
    let ptr = unsafe { libmpv2_sys::mpv_error_string(code) };
    if ptr.is_null() {
        return code.to_string();
    }
    unsafe { CStr::from_ptr(ptr) }
        .to_string_lossy()
        .into_owned()
}

struct SwRenderContext {
    ptr: NonNull<libmpv2_sys::mpv_render_context>,
}

impl SwRenderContext {
    fn create(mpv: &Mpv) -> Result<Self> {
        let mut params = [
            libmpv2_sys::mpv_render_param {
                type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_API_TYPE,
                data: libmpv2_sys::MPV_RENDER_API_TYPE_SW.as_ptr() as *mut c_void,
            },
            libmpv2_sys::mpv_render_param {
                type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_INVALID,
                data: std::ptr::null_mut(),
            },
        ];
        let mut ptr: *mut libmpv2_sys::mpv_render_context = std::ptr::null_mut();
        let code = unsafe {
            libmpv2_sys::mpv_render_context_create(&mut ptr, mpv.ctx.as_ptr(), params.as_mut_ptr())
        };
        if code < 0 || ptr.is_null() {
            return Err(Error::Pipeline(format!(
                "could not create the mpv software render context: {}",
                mpv_error_text(code)
            )));
        }
        let ptr = unsafe { NonNull::new_unchecked(ptr) };
        let context = Self { ptr };
        unsafe {
            libmpv2_sys::mpv_render_context_set_update_callback(
                context.as_ptr(),
                Some(sw_update_callback),
                std::ptr::null_mut(),
            );
        }
        Ok(context)
    }

    fn as_ptr(&self) -> *mut libmpv2_sys::mpv_render_context {
        self.ptr.as_ptr()
    }
}

impl Drop for SwRenderContext {
    fn drop(&mut self) {
        unsafe {
            libmpv2_sys::mpv_render_context_set_update_callback(
                self.as_ptr(),
                None,
                std::ptr::null_mut(),
            );
            libmpv2_sys::mpv_render_context_free(self.as_ptr());
        }
    }
}

struct Surface {
    view: Retained<NSView>,
    web_view: Retained<NSView>,
    web_view_was_opaque: bool,
    render: SwRenderContext,
    frame: RefCell<Vec<u8>>,
}

struct MpvPlayer {
    session_key: String,
    surface: Surface,
    mpv: Mpv,
    presented_frames: Cell<u64>,
    dropped_frames: u64,
    last_presented_frames: u64,
    last_sample_at: Instant,
    measured_fps: f64,
    tracks: Vec<NativeTrackInfo>,
    track_targets: Vec<TrackTarget>,
    tracks_dirty: bool,
    default_buffer: MpvBufferDefaults,
    error: RefCell<Option<String>>,
}

impl Drop for MpvPlayer {
    fn drop(&mut self) {
        let _ = self.mpv.command("stop", &[]);
        unsafe {
            let view_as_view: &NSView = &self.surface.view;
            view_as_view.setHidden(true);
            view_as_view.removeFromSuperview();
            let restored = self.surface.web_view_was_opaque;
            let restored_num = NSNumber::new_bool(restored);
            let key = NSString::from_str("drawsBackground");
            let _: () = msg_send![&*self.surface.web_view, setValue: &*restored_num, forKey: &*key];
            if let Some(layer) = self.surface.web_view.layer() {
                let _: () = msg_send![&*layer, setOpaque: restored];
            }
        }
    }
}

thread_local! {
    // MedusaVision: one macOS software-rendered surface per multiplex pane.
    static PLAYER: RefCell<Vec<MpvPlayer>> = const { RefCell::new(Vec::new()) };
}

fn ensure_c_locale() -> Result<()> {
    // libmpv parses floating point options through the C locale.
    let locale = unsafe { libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr()) };
    if locale.is_null() {
        return Err(Error::Pipeline(
            "mpv backend could not select the required C numeric locale".into(),
        ));
    }
    Ok(())
}

fn create_surface<R: Runtime>(
    app: &AppHandle<R>,
    payload: &NativeOpenRequest,
) -> Result<MpvPlayer> {
    let _marker = MainThreadMarker::new()
        .ok_or_else(|| Error::Pipeline("macOS video surface must be created on the main thread".into()))?;
    ensure_c_locale()?;
    let window = app
        .webview_windows()
        .into_values()
        .next()
        .ok_or_else(|| Error::Pipeline("no application window is available for video".into()))?;
    let ns_window_ptr = window
        .ns_window()
        .map_err(|error| Error::Pipeline(format!("could not access the macOS window: {error}")))?;
    if ns_window_ptr.is_null() {
        return Err(Error::Pipeline("the macOS window is not available".into()));
    }

    unsafe {
        let ns_window = &*(ns_window_ptr as *const NSWindow);
        let content_view = ns_window
            .contentView()
            .ok_or_else(|| Error::Pipeline("the macOS window has no content view".into()))?;
        let subviews = content_view.subviews();
        let web_view = subviews
            .firstObject()
            .ok_or_else(|| Error::Pipeline("the macOS webview is not available".into()))?;

        let bounds = NSRect {
            origin: NSPoint { x: 0.0, y: 0.0 },
            size: NSSize {
                width: payload.width.max(1.0),
                height: payload.height.max(1.0),
            },
        };
        let view = NSView::initWithFrame(NSView::alloc(_marker), bounds);
        let view_as_view: &NSView = &view;
        view_as_view.setHidden(true);
        content_view.addSubview_positioned_relativeTo(
            view_as_view,
            NSWindowOrderingMode::Below,
            Some(&*web_view),
        );
        let _: () = msg_send![view_as_view, setAutoresizingMask: 0usize];
        view_as_view.setWantsLayer(true);
        let layer = view_as_view
            .layer()
            .ok_or_else(|| Error::Pipeline("could not create the macOS video layer".into()))?;
        let black: *mut AnyObject = msg_send![objc2::class!(NSColor), blackColor];
        let cg_black: *mut AnyObject = msg_send![black, CGColor];
        let _: () = msg_send![&*layer, setBackgroundColor: cg_black];
        layer.setOpaque(true);
        layer.setContentsGravity(kCAGravityResize);
        layer.setContentsScale(1.0);

        let web_view_was_opaque: bool = msg_send![&*web_view, isOpaque];
        let _: () = msg_send![&*web_view, setWantsLayer: true];
        let no_num = NSNumber::new_bool(false);
        let key = NSString::from_str("drawsBackground");
        let _: () = msg_send![&*web_view, setValue: &*no_num, forKey: &*key];
        if let Some(layer) = web_view.layer() {
            let _: () = msg_send![&*layer, setOpaque: false];
        }

        let mpv = Mpv::with_initializer(|init| {
            init.set_option("vo", "libmpv")?;
            init.set_option("hwdec", "videotoolbox-copy")?;
            init.set_option("force-window", "no")?;
            init.set_option("video-timing-offset", 0.0_f64)?;
            init.set_option("keep-open", "yes")?;
            init.set_option("osc", "no")?;
            init.set_option("osd-level", "0")?;
            init.set_option("input-default-bindings", "no")?;
            init.set_option("input-media-keys", "no")?;
            init.set_option("cache", "yes")?;
            Ok(())
        })
        .map_err(mpv_error)?;
        mpv.disable_deprecated_events().map_err(mpv_error)?;
        mpv.disable_event(mpv_event_id::Tick).map_err(mpv_error)?;
        let default_buffer = MpvBufferDefaults::read(&mpv);

        let render = SwRenderContext::create(&mpv)?;

        // Keep the mpv handle in the player from the start; the surface and
        // render context are installed together once creation succeeds.
        let surface = Surface {
            view,
            web_view,
            web_view_was_opaque,
            render,
            frame: RefCell::new(Vec::new()),
        };
        let mut player = MpvPlayer {
            session_key: String::new(),
            surface,
            mpv,
            presented_frames: Cell::new(0),
            dropped_frames: 0,
            last_presented_frames: 0,
            last_sample_at: Instant::now(),
            measured_fps: 0.0,
            tracks: Vec::new(),
            track_targets: Vec::new(),
            tracks_dirty: true,
            default_buffer,
            error: RefCell::new(None),
        };
        place_surface(&player.surface, payload.x, payload.y, payload.width, payload.height)?;
        load_source(&mut player, payload)?;
        schedule_redraw();
        Ok(player)
    }
}

fn place_surface(surface: &Surface, x: f64, y: f64, width: f64, height: f64) -> Result<()> {
    let _marker = MainThreadMarker::new()
        .ok_or_else(|| Error::Pipeline("video layout must run on the main thread".into()))?;
    if !x.is_finite()
        || !y.is_finite()
        || !width.is_finite()
        || !height.is_finite()
    {
        return Err(Error::InvalidRequest("invalid native video geometry".into()));
    }
    unsafe {
        let view_as_view: &NSView = &surface.view;
        let parent = view_as_view
            .superview()
            .ok_or_else(|| Error::Pipeline("video surface has no parent view".into()))?;
        let parent_bounds = parent.bounds();
        let width = width.max(1.0);
        let height = height.max(1.0);
        let native_y = if parent.isFlipped() {
            y
        } else {
            parent_bounds.size.height - y - height
        };
        let frame = NSRect {
            origin: NSPoint {
                x,
                y: native_y,
            },
            size: NSSize { width, height },
        };
        view_as_view.setFrame(frame);
        let _: () = msg_send![view_as_view, setAutoresizingMask: 0usize];
        view_as_view.setHidden(false);
    }
    schedule_redraw();
    Ok(())
}

unsafe extern "C-unwind" fn release_sw_frame(
    _info: *mut c_void,
    data: NonNull<c_void>,
    size: usize,
) {
    unsafe {
        let slice = std::ptr::slice_from_raw_parts_mut(data.as_ptr() as *mut u8, size);
        drop(Box::from_raw(slice));
    }
}

fn render_now(player: &MpvPlayer) -> Result<()> {
    let _marker = MainThreadMarker::new()
        .ok_or_else(|| Error::Pipeline("video rendering must run on the main thread".into()))?;
    let view_as_view: &NSView = &player.surface.view;
    if view_as_view.isHidden() {
        return Ok(());
    }
    let bounds = view_as_view.bounds();
    let backing: NSRect = unsafe { msg_send![view_as_view, convertRectToBacking: bounds] };
    let width = backing.size.width.round() as i32;
    let height = backing.size.height.round() as i32;
    if width <= 1 || height <= 1 {
        return Ok(());
    }
    let packed = ((width as u64) << 32) | (height as u32 as u64);
    if LAST_SURFACE.swap(packed, Ordering::Relaxed) != packed {
        tracing::info!(width, height, "macOS mpv surface sized");
    }

    let render = &player.surface.render;
    unsafe {
        libmpv2_sys::mpv_render_context_update(render.as_ptr());
    }

    let stride = width as usize * 4;
    let length = stride * height as usize;
    let mut frame = player.surface.frame.borrow_mut();
    if frame.len() != length {
        frame.resize(length, 0);
    }
    let mut size = [width, height];
    let format = b"rgb0\0".as_ptr() as *mut c_void;
    let mut stride_value = stride;
    let pointer = frame.as_mut_ptr() as *mut c_void;
    let mut params = [
        libmpv2_sys::mpv_render_param {
            type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_SW_SIZE,
            data: size.as_mut_ptr() as *mut c_void,
        },
        libmpv2_sys::mpv_render_param {
            type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_SW_FORMAT,
            data: format,
        },
        libmpv2_sys::mpv_render_param {
            type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_SW_STRIDE,
            data: (&mut stride_value as *mut usize) as *mut c_void,
        },
        libmpv2_sys::mpv_render_param {
            type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_SW_POINTER,
            data: pointer,
        },
        libmpv2_sys::mpv_render_param {
            type_: libmpv2_sys::mpv_render_param_type_MPV_RENDER_PARAM_INVALID,
            data: std::ptr::null_mut(),
        },
    ];
    let code = unsafe { libmpv2_sys::mpv_render_context_render(render.as_ptr(), params.as_mut_ptr()) };
    if code < 0 {
        return Err(Error::Pipeline(format!(
            "mpv software render failed: {}",
            mpv_error_text(code)
        )));
    }
    unsafe {
        libmpv2_sys::mpv_render_context_report_swap(render.as_ptr());
    }

    let owned: Box<[u8]> = frame.as_slice().to_vec().into_boxed_slice();
    let length = owned.len();
    let raw = Box::into_raw(owned) as *mut c_void;
    let Some(provider) = (unsafe {
        CGDataProvider::with_data(
            std::ptr::null_mut(),
            raw as *const c_void,
            length,
            Some(release_sw_frame),
        )
    }) else {
        unsafe {
            let slice = std::ptr::slice_from_raw_parts_mut(raw as *mut u8, length);
            drop(Box::from_raw(slice));
        }
        return Err(Error::Pipeline("could not create the macOS frame provider".into()));
    };
    let Some(space) = CGColorSpace::new_device_rgb() else {
        return Err(Error::Pipeline("could not create the macOS RGB color space".into()));
    };
    let bitmap_info = CGBitmapInfo(
        CGImageAlphaInfo::NoneSkipLast.0 | CGImageByteOrderInfo::Order32Big.0,
    );
    let Some(image) = (unsafe {
        CGImage::new(
            width as usize,
            height as usize,
            8,
            32,
            stride,
            Some(&*space),
            bitmap_info,
            Some(&*provider),
            std::ptr::null(),
            false,
            CGColorRenderingIntent::RenderingIntentDefault,
        )
    }) else {
        return Err(Error::Pipeline("could not create the macOS video frame".into()));
    };
    if let Some(layer) = view_as_view.layer() {
        let scale = view_as_view
            .window()
            .map(|window| window.backingScaleFactor())
            .unwrap_or(1.0);
        layer.setContentsScale(scale);
        layer.setContentsGravity(unsafe { kCAGravityResize });
        let _: () = unsafe { msg_send![&*layer, setContents: &*image] };
    }
    player
        .presented_frames
        .set(player.presented_frames.get().saturating_add(1));
    Ok(())
}

fn load_source(player: &mut MpvPlayer, payload: &NativeOpenRequest) -> Result<()> {
    player.mpv.command("stop", &[]).map_err(mpv_error)?;
    configure_network(player, payload)?;
    configure_buffer(player, payload)?;
    player
        .mpv
        .set_property(
            "volume",
            if payload.muted {
                0.0
            } else {
                payload.volume.clamp(0.0, 1.0) * 100.0
            },
        )
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property("pause", !payload.autoplay)
        .map_err(mpv_error)?;
    let start = payload
        .start_position_seconds
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| format!("start={value:.3}"));
    let load_args: Vec<&str> = match start.as_deref() {
        Some(option) => vec![payload.uri.as_str(), "replace", "-1", option],
        None => vec![payload.uri.as_str(), "replace"],
    };
    player
        .mpv
        .command("loadfile", &load_args)
        .map_err(mpv_error)?;
    place_surface(
        &player.surface,
        payload.x,
        payload.y,
        payload.width,
        payload.height,
    )?;
    player.session_key.clone_from(&payload.session_key);
    player.tracks.clear();
    player.track_targets.clear();
    player.tracks_dirty = true;
    *player.error.borrow_mut() = None;
    player.last_presented_frames = player.presented_frames.get();
    player.last_sample_at = Instant::now();
    player.measured_fps = 0.0;
    Ok(())
}

fn configure_network(player: &MpvPlayer, payload: &NativeOpenRequest) -> Result<()> {
    let mut headers = payload.headers.clone();
    if let Some(value) = payload.cookies.as_ref().filter(|value| !value.is_empty()) {
        headers.insert("Cookie".into(), value.clone());
    }
    if let Some(value) = payload.referrer.as_ref().filter(|value| !value.is_empty()) {
        headers.insert("Referer".into(), value.clone());
    }
    if !headers.is_empty() {
        let values = headers
            .iter()
            .map(|(name, value)| format!("{name}: {value}"))
            .collect::<Vec<_>>();
        player
            .mpv
            .set_property("http-header-fields", encode_mpv_list(&values))
            .map_err(mpv_error)?;
    } else {
        player
            .mpv
            .set_property("http-header-fields", String::new())
            .map_err(mpv_error)?;
    }
    player
        .mpv
        .set_property(
            "user-agent",
            payload
                .user_agent
                .clone()
                .unwrap_or_else(|| "tauri-plugin-video".into()),
        )
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property("tls-ca-file", payload.tls_ca_file.clone().unwrap_or_default())
        .map_err(mpv_error)?;
    Ok(())
}

fn configure_buffer(player: &MpvPlayer, payload: &NativeOpenRequest) -> Result<()> {
    let (cache_seconds, readahead_seconds) = payload.max_buffer_ms.map_or(
        (
            player.default_buffer.cache_seconds,
            player.default_buffer.readahead_seconds,
        ),
        |milliseconds| {
            let seconds = (f64::from(milliseconds) / 1_000.0).clamp(3.0, 120.0);
            (seconds, seconds)
        },
    );
    let (forward_bytes, backward_bytes, donate_buffer) = payload.target_buffer_bytes.map_or(
        (
            player.default_buffer.forward_bytes,
            player.default_buffer.backward_bytes,
            player.default_buffer.donate_buffer,
        ),
        |requested| {
            let total = requested.clamp(8 * 1024 * 1024, i64::MAX as u64);
            let backward = (total / 4)
                .clamp(4 * 1024 * 1024, 16 * 1024 * 1024)
                .min(total / 2);
            ((total - backward) as i64, backward as i64, false)
        },
    );
    player
        .mpv
        .set_property("cache-secs", cache_seconds)
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property("demuxer-readahead-secs", readahead_seconds)
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property("demuxer-max-bytes", forward_bytes)
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property("demuxer-max-back-bytes", backward_bytes)
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property("demuxer-donate-buffer", donate_buffer)
        .map_err(mpv_error)?;
    player
        .mpv
        .set_property(
            "demuxer-hysteresis-secs",
            player.default_buffer.hysteresis_seconds,
        )
        .map_err(mpv_error)?;
    Ok(())
}

fn encode_mpv_list(values: &[String]) -> String {
    values
        .iter()
        .map(|value| format!("%{}%{}", value.len(), value))
        .collect::<Vec<_>>()
        .join(",")
}

pub fn open<R: Runtime>(
    app: &AppHandle<R>,
    payload: NativeOpenRequest,
) -> Result<NativePlaybackSnapshot> {
    PLAYER.with(|slot| {
        let mut slot = slot.borrow_mut();
        if let Some(index) = slot
            .iter()
            .position(|player| player.session_key == payload.session_key || player.session_key.is_empty())
        {
            load_source(&mut slot[index], &payload)?;
            return snapshot(&mut slot[index]);
        }
        let mut player = create_surface(app, &payload)?;
        let result = snapshot(&mut player)?;
        slot.push(player);
        Ok(result)
    })
}

pub fn control(payload: NativeControlRequest) -> Result<NativePlaybackSnapshot> {
    PLAYER.with(|slot| {
        let mut slot = slot.borrow_mut();
        let player = slot
            .iter_mut()
            .find(|player| player.session_key == payload.session_key)
            .ok_or_else(|| Error::InvalidRequest("native player is not open".into()))?;
        ensure_session(&player.session_key, &payload.session_key)?;
        match payload.action.as_str() {
            "play" => player.mpv.set_property("pause", false).map_err(mpv_error)?,
            "pause" => player.mpv.set_property("pause", true).map_err(mpv_error)?,
            "seek" => player
                .mpv
                .command("seek", &[&payload.value.max(0.0).to_string(), "absolute+exact"])
                .map_err(mpv_error)?,
            "volume" => player
                .mpv
                .set_property("volume", payload.value.clamp(0.0, 1.0) * 100.0)
                .map_err(mpv_error)?,
            "fit" => {
                player.mpv.set_property("keepaspect", true).map_err(mpv_error)?;
                player
                    .mpv
                    .set_property("video-unscaled", "no")
                    .map_err(mpv_error)?;
                player.mpv.set_property("panscan", 0.0_f64).map_err(mpv_error)?;
            }
            "crop" => {
                player.mpv.set_property("keepaspect", true).map_err(mpv_error)?;
                player
                    .mpv
                    .set_property("video-unscaled", "no")
                    .map_err(mpv_error)?;
                player.mpv.set_property("panscan", 1.0_f64).map_err(mpv_error)?;
            }
            "stretch" => {
                player.mpv.set_property("panscan", 0.0_f64).map_err(mpv_error)?;
                player
                    .mpv
                    .set_property("video-unscaled", "no")
                    .map_err(mpv_error)?;
                player.mpv.set_property("keepaspect", false).map_err(mpv_error)?;
            }
            "zoom" => player
                .mpv
                .set_property("video-zoom", payload.value.max(1.0).log2())
                .map_err(mpv_error)?,
            "track" => select_track(player, payload.index, true)?,
            "deselectTrack" => select_track(player, payload.index, false)?,
            action => {
                return Err(Error::InvalidRequest(format!(
                    "unsupported native action: {action}"
                )))
            }
        }
        snapshot(player)
    })
}

pub fn layout(payload: NativeLayoutRequest) -> Result<()> {
    PLAYER.with(|slot| {
        let slot = slot.borrow();
        let player = slot
            .iter()
            .find(|player| player.session_key == payload.session_key)
            .ok_or_else(|| Error::InvalidRequest("native player is not open".into()))?;
        ensure_session(&player.session_key, &payload.session_key)?;
        place_surface(&player.surface, payload.x, payload.y, payload.width, payload.height)
    })
}

pub fn stats(payload: NativeSessionRequest) -> Result<NativePlaybackSnapshot> {
    PLAYER.with(|slot| {
        let mut slot = slot.borrow_mut();
        let player = slot
            .iter_mut()
            .find(|player| player.session_key == payload.session_key)
            .ok_or_else(|| Error::InvalidRequest("native player is not open".into()))?;
        ensure_session(&player.session_key, &payload.session_key)?;
        snapshot(player)
    })
}

pub fn close(payload: NativeSessionRequest) -> Result<()> {
    PLAYER.with(|slot| {
        let mut slot = slot.borrow_mut();
        if let Some(player) = slot
            .iter_mut()
            .find(|player| player.session_key == payload.session_key)
        {
            let _ = player.mpv.command("stop", &[]);
            (&*player.surface.view).setHidden(true);
            player.session_key.clear();
            player.tracks.clear();
            player.track_targets.clear();
            player.tracks_dirty = true;
            *player.error.borrow_mut() = None;
        }
        Ok(())
    })
}

fn ensure_session(active: &str, requested: &str) -> Result<()> {
    if active == requested {
        Ok(())
    } else {
        Err(Error::InvalidRequest(
            "native player session is stale".into(),
        ))
    }
}

fn mpv_error(error: libmpv2::Error) -> Error {
    Error::Pipeline(error.to_string())
}

fn snapshot(player: &mut MpvPlayer) -> Result<NativePlaybackSnapshot> {
    drain_events(player)?;
    if let Some(error) = player.error.borrow().clone() {
        return Err(Error::Pipeline(error));
    }
    if player.tracks_dirty {
        refresh_tracks(player);
        player.tracks_dirty = false;
    }
    let position = property::<f64>(&player.mpv, "time-pos")
        .unwrap_or(0.0)
        .max(0.0);
    let duration = property::<f64>(&player.mpv, "duration")
        .unwrap_or(0.0)
        .max(0.0);
    let buffered = property::<f64>(&player.mpv, "demuxer-cache-time")
        .unwrap_or(position)
        .max(position)
        .min(duration.max(position));
    let rendered = player.presented_frames.get();
    let dropped = property::<i64>(&player.mpv, "frame-drop-count")
        .unwrap_or(0)
        .max(0) as u64;
    player.dropped_frames = dropped;
    let now = Instant::now();
    let elapsed = now.duration_since(player.last_sample_at).as_secs_f64();
    if elapsed >= 0.5 {
        player.measured_fps =
            rendered.saturating_sub(player.last_presented_frames) as f64 / elapsed;
        player.last_presented_frames = rendered;
        player.last_sample_at = now;
    }
    let video_width = property::<i64>(&player.mpv, "video-params/w")
        .unwrap_or(0)
        .max(0) as u32;
    let video_height = property::<i64>(&player.mpv, "video-params/h")
        .unwrap_or(0)
        .max(0) as u32;
    let paused = property::<bool>(&player.mpv, "pause").unwrap_or(true);
    let decoder = property::<String>(&player.mpv, "video-codec").unwrap_or_default();
    let hwdec =
        property::<String>(&player.mpv, "hwdec-current").unwrap_or_else(|| "software".into());
    Ok(NativePlaybackSnapshot {
        duration_seconds: duration,
        current_time_seconds: position,
        buffered_seconds: buffered,
        playing: !paused,
        video_width,
        video_height,
        tracks: player.tracks.clone(),
        presented_frames: rendered,
        dropped_frames: dropped,
        measured_fps: player.measured_fps,
        hardware_backend: format!("mpv:{hwdec}:{decoder}:macos-sw"),
        encoded_bytes_buffered: property::<i64>(&player.mpv, "cache-used")
            .unwrap_or(0)
            .max(0) as u64
            * 1024,
        average_frame_processing_us: 0.0,
    })
}

fn refresh_tracks(player: &mut MpvPlayer) {
    let count = property::<i64>(&player.mpv, "track-list/count")
        .unwrap_or(0)
        .max(0);
    let mut tracks = Vec::with_capacity(count as usize);
    let mut targets = Vec::with_capacity(count as usize);
    for source_index in 0..count {
        let prefix = format!("track-list/{source_index}");
        let track_type =
            property::<String>(&player.mpv, &format!("{prefix}/type")).unwrap_or_default();
        let kind = match track_type.as_str() {
            "video" => TrackKind::Video,
            "audio" => TrackKind::Audio,
            "sub" => TrackKind::Subtitle,
            _ => continue,
        };
        let mpv_id =
            property::<i64>(&player.mpv, &format!("{prefix}/id")).unwrap_or(source_index);
        let public_index = tracks.len() as i32;
        let language = property::<String>(&player.mpv, &format!("{prefix}/lang"))
            .unwrap_or_else(|| "und".into());
        let title =
            property::<String>(&player.mpv, &format!("{prefix}/title")).unwrap_or_default();
        let codec =
            property::<String>(&player.mpv, &format!("{prefix}/codec")).unwrap_or_default();
        let selected =
            property::<bool>(&player.mpv, &format!("{prefix}/selected")).unwrap_or(false);
        tracks.push(NativeTrackInfo {
            id: format!("mpv-{track_type}-{mpv_id}"),
            index: public_index,
            kind,
            language: language.clone(),
            label: if title.is_empty() {
                if language == "und" {
                    track_type.clone()
                } else {
                    language.to_uppercase()
                }
            } else {
                title
            },
            codec,
            selected,
        });
        targets.push(TrackTarget {
            public_index,
            mpv_id,
            kind,
        });
    }
    player.tracks = tracks;
    player.track_targets = targets;
}

fn select_track(player: &mut MpvPlayer, index: i32, enabled: bool) -> Result<()> {
    let target = player
        .track_targets
        .iter()
        .find(|target| target.public_index == index)
        .cloned()
        .ok_or_else(|| Error::InvalidRequest(format!("unknown native track index {index}")))?;
    let property = match target.kind {
        TrackKind::Video => "vid",
        TrackKind::Audio => "aid",
        TrackKind::Subtitle => "sid",
    };
    let result = if enabled {
        player
            .mpv
            .set_property(property, target.mpv_id)
            .map_err(mpv_error)
    } else {
        player.mpv.set_property(property, "no").map_err(mpv_error)
    };
    result?;
    player.tracks_dirty = true;
    Ok(())
}

fn drain_events(player: &mut MpvPlayer) -> Result<()> {
    for _ in 0..64 {
        let Some(event) = player.mpv.wait_event(0.0) else {
            break;
        };
        match event.map_err(mpv_error)? {
            Event::Shutdown => return Err(Error::Pipeline("mpv shut down".into())),
            Event::StartFile
            | Event::FileLoaded
            | Event::VideoReconfig
            | Event::AudioReconfig => player.tracks_dirty = true,
            Event::EndFile(_) => {}
            _ => {}
        }
    }
    Ok(())
}

fn property<T: libmpv2::GetData>(mpv: &Mpv, name: &str) -> Option<T> {
    mpv.get_property(name).ok()
}

#[derive(Clone, Copy)]
struct MpvBufferDefaults {
    cache_seconds: f64,
    readahead_seconds: f64,
    forward_bytes: i64,
    backward_bytes: i64,
    donate_buffer: bool,
    hysteresis_seconds: f64,
}

impl MpvBufferDefaults {
    fn read(mpv: &Mpv) -> Self {
        Self {
            cache_seconds: property(mpv, "cache-secs").unwrap_or(3_600_000.0),
            readahead_seconds: property(mpv, "demuxer-readahead-secs").unwrap_or(1.0),
            forward_bytes: property(mpv, "demuxer-max-bytes").unwrap_or(150 * 1024 * 1024),
            backward_bytes: property(mpv, "demuxer-max-back-bytes").unwrap_or(50 * 1024 * 1024),
            donate_buffer: property(mpv, "demuxer-donate-buffer").unwrap_or(true),
            hysteresis_seconds: property(mpv, "demuxer-hysteresis-secs").unwrap_or(0.0),
        }
    }
}

#[derive(Clone)]
struct TrackTarget {
    public_index: i32,
    mpv_id: i64,
    kind: TrackKind,
}
