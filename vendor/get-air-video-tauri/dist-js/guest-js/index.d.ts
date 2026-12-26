import type { AttachVideoOptions as CoreAttachVideoOptions, BackendVideoController } from '@get-air/video';
export { registerVideoControls, VIDEO_CONTROLS_ATTRIBUTE, type VideoControlsTarget, } from './native-surface-compositor';
export { getTauriVideoDiagnostics, TAURI_VIDEO_PACKAGE_NAME, TAURI_VIDEO_PACKAGE_VERSION, TAURI_VIDEO_PROTOCOL_VERSION, verifyTauriVideoProtocol, type NativeVideoPluginDiagnostics, type TauriVideoDiagnostics, type VideoNativeProtocolMismatchError, } from './protocol';
export type NativeVideoBackend = 'media3' | 'libvlc' | 'gstreamer' | 'mpv';
export interface NativeBufferOptions {
    /** Optional backend-specific minimum reserve override. Omit to use the player's default. */
    minSeconds?: number;
    /** Optional backend-specific maximum reserve override. Omit to use the player's default. */
    maxSeconds?: number;
    /** Optional initial-play reserve override. */
    playSeconds?: number;
    /** Optional post-stall reserve override. */
    rebufferSeconds?: number;
    /** Optional encoded-buffer target. Decoder surfaces are not included. */
    maxBytes?: number;
}
export interface AndroidPlaybackOptions {
    buffer?: NativeBufferOptions;
    /** Allow Media3 to try another installed MediaCodec decoder. This never switches engines. */
    decoderFallback?: boolean;
    dolbyVision?: 'hevc-base-layer' | 'platform';
    tunneling?: boolean;
}
export interface LinuxPlaybackOptions {
    buffer?: NativeBufferOptions;
}
export interface WindowsPlaybackOptions {
    buffer?: NativeBufferOptions;
}
export interface PlatformPlaybackOptions {
    android?: AndroidPlaybackOptions;
    /** Merged over android when deviceProfile is tv. */
    androidTv?: AndroidPlaybackOptions;
    linux?: LinuxPlaybackOptions;
    windows?: WindowsPlaybackOptions;
}
/** Internal native settings consumed only by the Tauri adapter. */
export interface NativeAttachVideoOptions extends CoreAttachVideoOptions {
    backend?: 'tauri';
    nativeBackend?: NativeVideoBackend;
    platform?: PlatformPlaybackOptions;
}
/** @internal Raw Tauri backend factory used by the public adapter. */
export declare function attachTauriBackend(element: HTMLVideoElement, options: NativeAttachVideoOptions): Promise<BackendVideoController>;
