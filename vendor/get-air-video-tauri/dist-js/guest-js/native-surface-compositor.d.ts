import { type NativeSurfaceLayout, type VisibleSurfaceBounds } from './native-surface-layout';
import { type VideoControlsTarget } from '@get-air/video';
export { VIDEO_CONTROLS_ATTRIBUTE, type VideoControlsTarget } from '@get-air/video';
/**
 * Marks arbitrary DOM as intentional video UI. The element can live anywhere
 * in the document; it does not need to be a child of or overlap the video.
 */
export declare function registerVideoControls(target: VideoControlsTarget): () => void;
export interface SurfaceCompositorFrame {
    bounds: VisibleSurfaceBounds;
    width: number;
    height: number;
    radii: CornerRadii;
    ancestors: readonly AncestorFrame[];
    occluders: readonly OccluderFrame[];
}
interface AncestorFrame {
    element: HTMLElement;
    rect: Rect;
}
interface OccluderFrame {
    element: HTMLElement;
    rect: Rect;
}
interface Rect {
    left: number;
    top: number;
    width: number;
    height: number;
}
interface PanelRect {
    left: number;
    top: number;
    width: number;
    height: number;
}
interface CornerRadius {
    x: number;
    y: number;
}
type CornerRadii = readonly [CornerRadius, CornerRadius, CornerRadius, CornerRadius];
/**
 * Owns the transparent aperture and exact background reconstruction around it.
 * Reads happen in `measure`; DOM writes happen in `commit`, keeping every
 * animation frame free of read/write layout thrashing.
 */
export declare class NativeSurfaceCompositor {
    #private;
    constructor(owner: string, anchor: HTMLVideoElement);
    measure(layout: NativeSurfaceLayout, scale: number): SurfaceCompositorFrame;
    commit(frame: SurfaceCompositorFrame): void;
    /** Re-reads backgrounds and repairs the ancestor chain after DOM changes. */
    refresh(): void;
    /**
     * Watches only mutations that can move the anchor or change a drilled
     * background. Unrelated component updates do not enter the layout path.
     */
    observe(onInvalidated: (backgroundChanged: boolean) => void): () => void;
    release(): void;
}
export declare function outsidePanels(ancestor: Rect, hole: VisibleSurfaceBounds): readonly PanelRect[];
