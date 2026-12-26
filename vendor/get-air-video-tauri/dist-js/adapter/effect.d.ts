import { type TauriPlaybackOptions } from './index';
export * from '@get-air/video/effect';
export { VideoNativeProtocolMismatchError } from '../guest-js/protocol-error';
export declare function layerTauriVideoBackend(defaults?: TauriPlaybackOptions): import("effect/Layer").Layer<import("@get-air/video/effect").VideoBackendRegistryService, never, never>;
export declare const TauriVideoBackendLive: import("effect/Layer").Layer<import("@get-air/video/effect").VideoBackendRegistryService, never, never>;
