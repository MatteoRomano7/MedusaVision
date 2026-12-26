import type { HttpTransport } from '@get-air/http';
import { type AttachVideoOptions, type BackendVideoController, type VideoBackendAdapter, type VideoClient, type VideoClientOptions, type VideoController, type VideoSource } from '@get-air/video';
import type { VideoNativeProtocolMismatchError } from '../guest-js/protocol-error';
import { type AndroidPlaybackOptions as LegacyAndroidPlaybackOptions, type LinuxPlaybackOptions as LegacyLinuxPlaybackOptions, type NativeBufferOptions as LegacyNativeBufferOptions, type NativeVideoBackend, type WindowsPlaybackOptions as LegacyWindowsPlaybackOptions } from '../guest-js/index';
export * from '@get-air/video';
export { registerVideoControls, VIDEO_CONTROLS_ATTRIBUTE, type VideoControlsTarget, } from '../guest-js/native-surface-compositor';
export { getTauriVideoDiagnostics, TAURI_VIDEO_PACKAGE_NAME, TAURI_VIDEO_PACKAGE_VERSION, TAURI_VIDEO_PROTOCOL_VERSION, verifyTauriVideoProtocol, type NativeVideoPluginDiagnostics, type TauriVideoDiagnostics, type VideoNativeProtocolMismatchError, } from '../guest-js/protocol';
export type NativeBufferOptions = LegacyNativeBufferOptions;
export type AndroidPlaybackOptions = LegacyAndroidPlaybackOptions;
export type LinuxPlaybackOptions = LegacyLinuxPlaybackOptions;
export type WindowsPlaybackOptions = LegacyWindowsPlaybackOptions;
export type { NativeVideoBackend };
export interface TauriPlaybackOptions {
    /** Native engine selected behind the Tauri adapter. */
    engine?: NativeVideoBackend;
    android?: AndroidPlaybackOptions;
    /** Merged over android when deviceProfile is tv. */
    androidTv?: AndroidPlaybackOptions;
    linux?: LinuxPlaybackOptions;
    windows?: WindowsPlaybackOptions;
}
declare module '@get-air/video' {
    interface VideoBackendOptionsMap {
        tauri: TauriPlaybackOptions;
    }
    interface VideoPlayerErrorMap {
        VideoNativeProtocolMismatchError: VideoNativeProtocolMismatchError;
    }
}
export interface TauriVideoClientOptions extends VideoClientOptions {
    readonly playback?: TauriPlaybackOptions;
}
export declare function tauriVideoBackend(defaults?: TauriPlaybackOptions): VideoBackendAdapter;
/** Create the common Air client with the native Tauri backend installed. */
export declare function createTauriVideoClient(options?: TauriVideoClientOptions): VideoClient;
/** Same Promise API as @get-air/video, with the Tauri adapter installed. */
export declare function attachVideo(element: HTMLVideoElement, options: AttachVideoOptions): Promise<VideoController>;
export declare function attachTauriVideo(element: HTMLVideoElement, options: AttachVideoOptions): Promise<VideoController>;
/** Raw adapter factory for advanced registry/Effect integrations. */
export declare function attachTauriBackend(element: HTMLVideoElement, options: AttachVideoOptions, defaults?: TauriPlaybackOptions): Promise<BackendVideoController>;
export type { AttachVideoOptions, VideoClient, VideoController, VideoSource, HttpTransport };
