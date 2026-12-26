export interface NativeSurfaceLayout {
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface NativeSurfacePosition extends NativeSurfaceLayout {
    scrollX: number;
    scrollY: number;
}
export interface RectLike {
    left: number;
    top: number;
    width: number;
    height: number;
}
export interface ViewportLike {
    width: number;
    height: number;
}
export interface VisibleSurfaceBounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}
export declare function snapNativeSurfaceLayout(rect: RectLike, android: boolean, scale: number): NativeSurfaceLayout;
export declare function visibleSurfaceBounds(layout: NativeSurfaceLayout, scale: number, viewport: ViewportLike): VisibleSurfaceBounds;
export declare function sameNativeSurfacePosition(left: NativeSurfacePosition, right: NativeSurfacePosition | undefined, android: boolean): boolean;
