import { layerVideoBackends } from '@get-air/video/effect';
export * from '@get-air/video/effect';
import { tauriVideoBackend } from './index.js';
export { VideoNativeProtocolMismatchError } from './protocol-error-B02ERJIS.js';
import '@get-air/video';
import '@tauri-apps/api/core';
import 'effect';

function layerTauriVideoBackend(defaults = {}) {
    return layerVideoBackends([tauriVideoBackend(defaults)]);
}
const TauriVideoBackendLive = layerTauriVideoBackend();

export { TauriVideoBackendLive, layerTauriVideoBackend };
//# sourceMappingURL=effect.js.map
