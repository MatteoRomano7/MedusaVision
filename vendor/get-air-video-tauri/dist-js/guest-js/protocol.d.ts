import type { VideoNativeProtocolMismatchError } from './protocol-error';
/**
 * Increment only for a backward-incompatible native command, payload,
 * response, or serialized-error change. Additive diagnostics and capabilities
 * remain compatible at the same protocol version.
 */
export declare const TAURI_VIDEO_PROTOCOL_VERSION: 1;
export declare const TAURI_VIDEO_PACKAGE_NAME: "@get-air/video-tauri";
export declare const TAURI_VIDEO_PACKAGE_VERSION: "0.3.0";
export interface NativeVideoPluginDiagnostics {
    readonly protocolVersion: number;
    readonly crateName: string;
    readonly crateVersion: string;
}
export interface TauriVideoDiagnostics extends NativeVideoPluginDiagnostics {
    readonly packageName: typeof TAURI_VIDEO_PACKAGE_NAME;
    readonly packageVersion: string;
}
export type { VideoNativeProtocolMismatchError };
/** Read npm-adapter and native-crate identity without opening a player. */
export declare function getTauriVideoDiagnostics(): Promise<TauriVideoDiagnostics>;
/**
 * Verify the JS/Rust wire contract before any stateful native command runs.
 * Missing diagnostic support identifies an older, incompatible Rust plugin.
 */
export declare function verifyTauriVideoProtocol(): Promise<TauriVideoDiagnostics>;
/** @internal Test isolation for the module-level successful-handshake cache. */
export declare function clearVerifiedTauriVideoProtocolForTesting(): void;
