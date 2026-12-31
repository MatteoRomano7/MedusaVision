import { registerVideoControls as registerVideoControls$1, VIDEO_CONTROLS_ATTRIBUTE, markVideoPlayerError, createVideoClient } from '@get-air/video';
export * from '@get-air/video';
export { VIDEO_CONTROLS_ATTRIBUTE } from '@get-air/video';
import { invoke } from '@tauri-apps/api/core';

function snapNativeSurfaceLayout(rect, android, scale) {
    const snap = android ? Math.trunc : Math.round;
    return {
        x: snap(rect.left * scale),
        y: snap(rect.top * scale),
        width: Math.max(1, snap(rect.width * scale)),
        height: Math.max(1, snap(rect.height * scale)),
    };
}
function visibleSurfaceBounds(layout, scale, viewport) {
    return {
        left: clamp$1(layout.x / scale, 0, viewport.width),
        top: clamp$1(layout.y / scale, 0, viewport.height),
        right: clamp$1((layout.x + layout.width) / scale, 0, viewport.width),
        bottom: clamp$1((layout.y + layout.height) / scale, 0, viewport.height),
    };
}
function sameNativeSurfacePosition(left, right, android) {
    if (!right)
        return false;
    const leftX = android ? left.x + left.scrollX : left.x;
    const leftY = android ? left.y + left.scrollY : left.y;
    const rightX = android ? right.x + right.scrollX : right.x;
    const rightY = android ? right.y + right.scrollY : right.y;
    return Math.abs(leftX - rightX) < 0.5
        && Math.abs(leftY - rightY) < 0.5
        && Math.abs(left.width - right.width) < 0.5
        && Math.abs(left.height - right.height) < 0.5
        && sameOptionalRect(left.surfaceAperture, right.surfaceAperture)
        && (left.surfaceOverlays?.length ?? 0) === (right.surfaceOverlays?.length ?? 0)
        && (left.surfaceOverlays ?? []).every((rect, index) => (
            sameOptionalRect(rect, right.surfaceOverlays?.[index])
        ));
}
function sameOptionalRect(left, right) {
    if (!left || !right)
        return left === right;
    return Math.abs(left.left - right.left) < 0.5
        && Math.abs(left.top - right.top) < 0.5
        && Math.abs(left.width - right.width) < 0.5
        && Math.abs(left.height - right.height) < 0.5
        && Math.abs((left.radiusX ?? 0) - (right.radiusX ?? 0)) < 0.5
        && Math.abs((left.radiusY ?? 0) - (right.radiusY ?? 0)) < 0.5;
}
function clamp$1(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Marks arbitrary DOM as intentional video UI. The element can live anywhere
 * in the document; it does not need to be a child of or overlap the video.
 */
function registerVideoControls(target) {
    const release = registerVideoControls$1(target);
    refreshActiveOccluders();
    let registered = true;
    return () => {
        if (!registered)
            return;
        registered = false;
        release();
        refreshActiveOccluders();
    };
}
const nativeCssSurfaceScope = globalThis;
/**
 * Owns the transparent aperture and exact background reconstruction around it.
 * Reads happen in `measure`; DOM writes happen in `commit`, keeping every
 * animation frame free of read/write layout thrashing.
 */
class NativeSurfaceCompositor {
    #owner;
    #anchor;
    constructor(owner, anchor) {
        this.#owner = owner;
        this.#anchor = anchor;
        claimSurface(owner, anchor);
    }
    measure(layout, scale) {
        const state = this.#state();
        const surfaceBounds = {
            left: layout.x / scale,
            top: layout.y / scale,
            right: (layout.x + layout.width) / scale,
            bottom: (layout.y + layout.height) / scale,
        };
        let bounds = visibleSurfaceBounds(layout, scale, {
            width: window.innerWidth,
            height: window.innerHeight,
        });
        let radii = radiiForIntersection(bounds, surfaceBounds, parseCornerRadii(state?.anchorRadii ?? ZERO_RADIUS_STYLES, surfaceBounds));
        if (!state)
            return {
                bounds,
                width: layout.width / scale,
                height: layout.height / scale,
                radii,
                ancestors: [],
                occluders: [],
                overlays: [],
            };
        const ancestors = state.drilled.map(({ element }) => ({
            element,
            rect: rectFrom(element.getBoundingClientRect()),
        }));
        const occluders = state.occluders.map(({ element }) => ({
            element,
            rect: rectFrom(element.getBoundingClientRect()),
        }));
        const overlays = Array.from(document.querySelectorAll(`[${VIDEO_CONTROLS_ATTRIBUTE}]`), (element) => rectFrom(element.getBoundingClientRect())).filter(({ width, height }) => width > 0 && height > 0);
        for (let index = 0; index < ancestors.length; index += 1) {
            const ancestor = state.drilled[index];
            const clip = ancestorClip(ancestors[index].rect, ancestor);
            if (!clip)
                continue;
            const nextBounds = intersectBounds(bounds, clip);
            radii = mergeIntersectionRadii(bounds, radii, nextBounds, clip, innerCornerRadii(ancestor, ancestors[index].rect));
            bounds = nextBounds;
        }
        return {
            bounds,
            width: layout.width / scale,
            height: layout.height / scale,
            radii,
            ancestors,
            occluders,
            overlays,
        };
    }
    commit(frame) {
        const state = this.#state();
        if (!state)
            return;
        state.lastBounds = frame.bounds;
        for (let index = 0; index < state.drilled.length; index += 1) {
            const ancestor = state.drilled[index];
            const measured = frame.ancestors[index];
            if (measured?.element !== ancestor.element)
                continue;
            commitAncestor(ancestor, measured.rect, frame.bounds, frame.radii);
        }
        for (let index = 0; index < state.occluders.length; index += 1) {
            const occluder = state.occluders[index];
            const measured = frame.occluders[index];
            if (measured?.element !== occluder.element)
                continue;
            commitOccluder(occluder, measured.rect, frame.bounds);
        }
        const root = document.documentElement;
        setProperty(root, '--tauri-native-video-left', `${frame.bounds.left}px`);
        setProperty(root, '--tauri-native-video-top', `${frame.bounds.top}px`);
        setProperty(root, '--tauri-native-video-right', `${frame.bounds.right}px`);
        setProperty(root, '--tauri-native-video-bottom', `${frame.bounds.bottom}px`);
        setProperty(root, '--tauri-native-video-width', `${frame.width}px`);
        setProperty(root, '--tauri-native-video-height', `${frame.height}px`);
    }
    /** Re-reads backgrounds and repairs the ancestor chain after DOM changes. */
    refresh() {
        const state = this.#state();
        if (!state)
            return;
        const elements = collectAncestors(this.#anchor);
        const chainChanged = elements.length !== state.drilled.length
            || elements.some((element, index) => state.drilled[index]?.element !== element);
        if (chainChanged)
            rebuildAncestors(state, elements);
        else
            refreshBackgrounds(state);
        rebuildOccluders(state);
    }
    /**
     * Watches only mutations that can move the anchor or change a drilled
     * background. Unrelated component updates do not enter the layout path.
     */
    observe(onInvalidated) {
        if (typeof MutationObserver === 'undefined')
            return () => undefined;
        const observer = new MutationObserver((records) => {
            const state = this.#state();
            if (!state)
                return;
            let layoutChanged = false;
            let backgroundChanged = false;
            for (const record of records) {
                if (record.type === 'attributes') {
                    if (nativeCoordinateMutation(record))
                        continue;
                    if (record.target === this.#anchor
                        || state.drilled.some(({ element }) => element === record.target)) {
                        layoutChanged = true;
                        backgroundChanged = true;
                    }
                    continue;
                }
                if (stylesheetMutation(record) || structuralMutation(record, state))
                    backgroundChanged = true;
                if (state.drilled.some(({ element }) => element === record.target)
                    || mutationContains(record, this.#anchor)) {
                    layoutChanged = true;
                }
            }
            if (layoutChanged || backgroundChanged)
                onInvalidated(backgroundChanged);
        });
        observer.observe(document.documentElement, {
            attributes: true,
            attributeOldValue: true,
            attributeFilter: ['class', 'style'],
            childList: true,
            subtree: true,
        });
        return () => observer.disconnect();
    }
    release() {
        releaseSurface(this.#owner);
    }
    #state() {
        const state = nativeCssSurfaceScope.__TAURI_VIDEO_NATIVE_CSS_SURFACE__;
        return state?.owner === this.#owner && state.anchor === this.#anchor ? state : undefined;
    }
}
function outsidePanels(ancestor, hole) {
    const right = ancestor.left + ancestor.width;
    const bottom = ancestor.top + ancestor.height;
    const intersectionLeft = clamp(hole.left, ancestor.left, right);
    const intersectionTop = clamp(hole.top, ancestor.top, bottom);
    const intersectionRight = clamp(hole.right, ancestor.left, right);
    const intersectionBottom = clamp(hole.bottom, ancestor.top, bottom);
    if (intersectionRight <= intersectionLeft || intersectionBottom <= intersectionTop) {
        return [
            { left: 0, top: 0, width: ancestor.width, height: ancestor.height },
            EMPTY_PANEL,
            EMPTY_PANEL,
            EMPTY_PANEL,
        ];
    }
    const localLeft = intersectionLeft - ancestor.left;
    const localTop = intersectionTop - ancestor.top;
    const localRight = intersectionRight - ancestor.left;
    const localBottom = intersectionBottom - ancestor.top;
    return [
        { left: 0, top: 0, width: ancestor.width, height: localTop },
        { left: 0, top: localBottom, width: ancestor.width, height: ancestor.height - localBottom },
        { left: 0, top: localTop, width: localLeft, height: localBottom - localTop },
        {
            left: localRight,
            top: localTop,
            width: ancestor.width - localRight,
            height: localBottom - localTop,
        },
    ];
}
const EMPTY_PANEL = Object.freeze({ left: 0, top: 0, width: 0, height: 0 });
function claimSurface(owner, anchor) {
    const existing = nativeCssSurfaceScope.__TAURI_VIDEO_NATIVE_CSS_SURFACE__;
    if (existing?.anchor === anchor && existing.layer.isConnected) {
        for (const ancestor of existing.drilled) {
            if (ancestor.element.getAttribute('data-tauri-native-video-hole') === existing.owner) {
                ancestor.element.setAttribute('data-tauri-native-video-hole', owner);
            }
        }
        for (const occluder of existing.occluders) {
            if (occluder.element.getAttribute(OCCLUDER_ATTRIBUTE) === existing.owner) {
                occluder.element.setAttribute(OCCLUDER_ATTRIBUTE, owner);
            }
            occluder.owner = owner;
        }
        existing.owner = owner;
        existing.style.textContent = holeStyle(owner);
        document.documentElement.dataset.tauriNativeVideoSession = owner;
        return;
    }
    if (existing)
        releaseSurface(existing.owner);
    removeOrphanedSurfaceNodes();
    const root = document.documentElement;
    const layer = document.createElement('div');
    layer.dataset.tauriNativeVideoBackdrop = '';
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, {
        position: 'fixed',
        zIndex: '-2147483647',
        inset: '0',
        overflow: 'hidden',
        pointerEvents: 'none',
        contain: 'strict',
    });
    const style = document.createElement('style');
    style.dataset.tauriNativeVideoBackdropStyle = '';
    style.textContent = holeStyle(owner);
    layer.append(style);
    document.body.prepend(layer);
    const state = {
        owner,
        anchor,
        layer,
        style,
        drilled: [],
        rootHadClass: root.classList.contains('tauri-native-video'),
        previousSession: root.dataset.tauriNativeVideoSession,
        anchorRadii: readCornerRadiusStyles(anchor),
        occluders: [],
        protectedElements: new Set(),
    };
    rebuildAncestors(state, collectAncestors(anchor));
    root.dataset.tauriNativeVideoSession = owner;
    root.classList.add('tauri-native-video');
    nativeCssSurfaceScope.__TAURI_VIDEO_NATIVE_CSS_SURFACE__ = state;
    rebuildOccluders(state);
}
function rebuildAncestors(state, elements) {
    for (const ancestor of state.drilled)
        restoreAncestor(ancestor, state.owner);
    state.drilled = [];
    // The outer background paints first, then progressively more local surfaces.
    for (const element of [...elements].reverse()) {
        const ancestor = createAncestor(element, state.owner);
        state.drilled.unshift(ancestor);
        state.layer.append(ancestor.mirror);
    }
}
function rebuildOccluders(state) {
    for (const occluder of state.occluders)
        restoreOccluder(occluder);
    state.occluders = [];
    const protectedElements = new Set();
    protectPath(state.anchor, protectedElements);
    for (const controls of document.querySelectorAll(`[${VIDEO_CONTROLS_ATTRIBUTE}]`)) {
        protectPath(controls, protectedElements);
    }
    state.protectedElements = protectedElements;
    const visit = (element) => {
        if (element === state.layer || !element.isConnected)
            return;
        if (element === state.anchor || element.hasAttribute(VIDEO_CONTROLS_ATTRIBUTE))
            return;
        if (protectedElements.has(element)) {
            for (const child of element.children) {
                if (child instanceof HTMLElement)
                    visit(child);
            }
            return;
        }
        if (element instanceof HTMLScriptElement || element instanceof HTMLStyleElement)
            return;
        state.occluders.push({
            element,
            owner: state.owner,
            active: false,
            previousOwner: element.getAttribute(OCCLUDER_ATTRIBUTE),
            previousImage: inlineProperty(element, MASK_IMAGE_PROPERTY),
            previousPosition: inlineProperty(element, MASK_POSITION_PROPERTY),
            previousSize: inlineProperty(element, MASK_SIZE_PROPERTY),
        });
    };
    for (const child of document.body.children) {
        if (child instanceof HTMLElement)
            visit(child);
    }
    if (state.lastBounds) {
        for (const occluder of state.occluders) {
            commitOccluder(occluder, rectFrom(occluder.element.getBoundingClientRect()), state.lastBounds);
        }
    }
}
function protectPath(element, protectedElements) {
    for (let current = element; current; current = current.parentElement) {
        protectedElements.add(current);
    }
}
function refreshActiveOccluders() {
    const state = nativeCssSurfaceScope.__TAURI_VIDEO_NATIVE_CSS_SURFACE__;
    if (state)
        rebuildOccluders(state);
}
function createAncestor(element, owner) {
    const mirror = document.createElement('div');
    mirror.dataset.tauriNativeVideoBackground = '';
    Object.assign(mirror.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        overflow: 'hidden',
        pointerEvents: 'none',
    });
    const ancestor = {
        element,
        previousOwner: element.getAttribute('data-tauri-native-video-hole'),
        mirror,
        panels: [],
        clipsX: false,
        clipsY: false,
        borderLeft: 0,
        borderTop: 0,
        borderRight: 0,
        borderBottom: 0,
        radii: ZERO_RADIUS_STYLES,
        paintsBackground: false,
    };
    const background = readBackground(element);
    element.setAttribute('data-tauri-native-video-hole', owner);
    applyBackground(ancestor, background);
    return ancestor;
}
function refreshBackgrounds(state) {
    // Read the real page styling with the aperture rule temporarily disabled.
    // All writes happen before all reads, and all mirror writes happen after,
    // so one refresh causes at most one style/layout calculation.
    for (const ancestor of state.drilled) {
        if (ancestor.element.getAttribute('data-tauri-native-video-hole') === state.owner) {
            ancestor.element.removeAttribute('data-tauri-native-video-hole');
        }
    }
    const backgrounds = state.drilled.map(({ element }) => readBackground(element));
    state.anchorRadii = readCornerRadiusStyles(state.anchor);
    for (const ancestor of state.drilled) {
        ancestor.element.setAttribute('data-tauri-native-video-hole', state.owner);
    }
    for (let index = 0; index < state.drilled.length; index += 1) {
        applyBackground(state.drilled[index], backgrounds[index]);
    }
}
function readBackground(element) {
    const computed = getComputedStyle(element);
    const names = [
        'background-color',
        'background-image',
        'background-position',
        'background-size',
        'background-repeat',
        'background-origin',
        'background-clip',
        'background-attachment',
        'background-blend-mode',
        'box-sizing',
        'padding-top',
        'padding-right',
        'padding-bottom',
        'padding-left',
        'border-top-width',
        'border-right-width',
        'border-bottom-width',
        'border-left-width',
        'border-top-style',
        'border-right-style',
        'border-bottom-style',
        'border-left-style',
    ];
    return {
        properties: names.map((property) => [property, computed.getPropertyValue(property)]),
        borderRadius: computed.borderRadius,
        clipsX: clipsOverflow(computed.overflowX),
        clipsY: clipsOverflow(computed.overflowY),
        borderLeft: cssPixels(computed.borderLeftWidth),
        borderTop: cssPixels(computed.borderTopWidth),
        borderRight: cssPixels(computed.borderRightWidth),
        borderBottom: cssPixels(computed.borderBottomWidth),
        radii: readCornerRadiusStyles(element, computed),
        paintsBackground: hasVisibleBackground(computed),
    };
}
function applyBackground(ancestor, snapshot) {
    ancestor.paintsBackground = snapshot.paintsBackground;
    if (snapshot.paintsBackground && ancestor.panels.length === 0)
        createBackgroundPanels(ancestor);
    setStyle(ancestor.mirror, 'display', snapshot.paintsBackground ? 'block' : 'none');
    for (const panel of ancestor.panels) {
        for (const [property, value] of snapshot.properties) {
            setStyle(panel.paint, property, value);
        }
        setStyle(panel.paint, 'border-color', 'transparent');
    }
    setStyle(ancestor.mirror, 'border-radius', snapshot.borderRadius);
    ancestor.clipsX = snapshot.clipsX;
    ancestor.clipsY = snapshot.clipsY;
    ancestor.borderLeft = snapshot.borderLeft;
    ancestor.borderTop = snapshot.borderTop;
    ancestor.borderRight = snapshot.borderRight;
    ancestor.borderBottom = snapshot.borderBottom;
    ancestor.radii = snapshot.radii;
}
function commitAncestor(ancestor, rect, hole, radii) {
    if (!ancestor.paintsBackground)
        return;
    setStyle(ancestor.mirror, 'transform', `translate3d(${rect.left}px, ${rect.top}px, 0)`);
    setStyle(ancestor.mirror, 'width', `${Math.max(0, rect.width)}px`);
    setStyle(ancestor.mirror, 'height', `${Math.max(0, rect.height)}px`);
    const panels = outsidePanels(rect, hole);
    for (let index = 0; index < 4; index += 1) {
        const panel = ancestor.panels[index];
        const region = panels[index];
        setStyle(panel.clip, 'transform', `translate3d(${region.left}px, ${region.top}px, 0)`);
        setStyle(panel.clip, 'width', `${Math.max(0, region.width)}px`);
        setStyle(panel.clip, 'height', `${Math.max(0, region.height)}px`);
        setStyle(panel.paint, 'transform', `translate3d(${-region.left}px, ${-region.top}px, 0)`);
        setStyle(panel.paint, 'width', `${Math.max(0, rect.width)}px`);
        setStyle(panel.paint, 'height', `${Math.max(0, rect.height)}px`);
    }
    const corners = cornerPanels(hole, radii);
    for (let index = 0; index < 4; index += 1) {
        const panel = ancestor.panels[index + 4];
        const region = corners[index];
        const localLeft = region.left - rect.left;
        const localTop = region.top - rect.top;
        setStyle(panel.clip, 'transform', `translate3d(${localLeft}px, ${localTop}px, 0)`);
        setStyle(panel.clip, 'width', `${Math.max(0, region.width)}px`);
        setStyle(panel.clip, 'height', `${Math.max(0, region.height)}px`);
        setStyle(panel.paint, 'transform', `translate3d(${-localLeft}px, ${-localTop}px, 0)`);
        setStyle(panel.paint, 'width', `${Math.max(0, rect.width)}px`);
        setStyle(panel.paint, 'height', `${Math.max(0, rect.height)}px`);
    }
}
function commitOccluder(occluder, rect, hole) {
    const right = rect.left + rect.width;
    const bottom = rect.top + rect.height;
    const left = Math.max(rect.left, hole.left);
    const top = Math.max(rect.top, hole.top);
    const clippedRight = Math.min(right, hole.right);
    const clippedBottom = Math.min(bottom, hole.bottom);
    if (rect.width <= 0 || rect.height <= 0 || clippedRight <= left || clippedBottom <= top) {
        restoreOccluder(occluder);
        return;
    }
    const panels = outsidePanels(rect, hole).filter(({ width, height }) => width > 0 && height > 0);
    const image = panels.length > 0
        ? panels.map(() => 'linear-gradient(#000, #000)').join(',')
        : 'linear-gradient(transparent, transparent)';
    const position = panels.length > 0
        ? panels.map(({ left: x, top: y }) => `${x}px ${y}px`).join(',')
        : '0 0';
    const size = panels.length > 0
        ? panels.map(({ width, height }) => `${width}px ${height}px`).join(',')
        : '100% 100%';
    if (occluder.element.getAttribute(OCCLUDER_ATTRIBUTE) !== occluder.owner) {
        occluder.element.setAttribute(OCCLUDER_ATTRIBUTE, occluder.owner);
    }
    occluder.active = true;
    setImportantProperty(occluder.element, MASK_IMAGE_PROPERTY, image);
    setImportantProperty(occluder.element, MASK_POSITION_PROPERTY, position);
    setImportantProperty(occluder.element, MASK_SIZE_PROPERTY, size);
}
function createBackgroundPanels(ancestor) {
    ancestor.panels = Array.from({ length: 8 }, (_, index) => {
        const clip = document.createElement('div');
        const paint = document.createElement('div');
        Object.assign(clip.style, { position: 'absolute', overflow: 'hidden' });
        Object.assign(paint.style, { position: 'absolute', top: '0', left: '0' });
        if (index >= 4)
            clip.style.clipPath = CORNER_CLIP_PATHS[index - 4];
        clip.append(paint);
        ancestor.mirror.append(clip);
        return { clip, paint };
    });
}
function releaseSurface(owner) {
    const state = nativeCssSurfaceScope.__TAURI_VIDEO_NATIVE_CSS_SURFACE__;
    if (!state || state.owner !== owner)
        return;
    for (const ancestor of state.drilled)
        restoreAncestor(ancestor, owner);
    for (const occluder of state.occluders)
        restoreOccluder(occluder);
    state.layer.remove();
    const root = document.documentElement;
    if (state.previousSession === undefined)
        delete root.dataset.tauriNativeVideoSession;
    else
        root.dataset.tauriNativeVideoSession = state.previousSession;
    if (!state.rootHadClass)
        root.classList.remove('tauri-native-video');
    for (const property of NATIVE_VIDEO_CSS_PROPERTIES)
        root.style.removeProperty(property);
    delete nativeCssSurfaceScope.__TAURI_VIDEO_NATIVE_CSS_SURFACE__;
}
function restoreAncestor(ancestor, owner) {
    if (ancestor.element.getAttribute('data-tauri-native-video-hole') === owner) {
        if (ancestor.previousOwner === null)
            ancestor.element.removeAttribute('data-tauri-native-video-hole');
        else
            ancestor.element.setAttribute('data-tauri-native-video-hole', ancestor.previousOwner);
    }
    ancestor.mirror.remove();
}
function restoreOccluder(occluder) {
    if (!occluder.active)
        return;
    if (occluder.element.getAttribute(OCCLUDER_ATTRIBUTE) === occluder.owner) {
        if (occluder.previousOwner === null)
            occluder.element.removeAttribute(OCCLUDER_ATTRIBUTE);
        else
            occluder.element.setAttribute(OCCLUDER_ATTRIBUTE, occluder.previousOwner);
    }
    restoreInlineProperty(occluder.element, MASK_IMAGE_PROPERTY, occluder.previousImage);
    restoreInlineProperty(occluder.element, MASK_POSITION_PROPERTY, occluder.previousPosition);
    restoreInlineProperty(occluder.element, MASK_SIZE_PROPERTY, occluder.previousSize);
    occluder.active = false;
}
function collectAncestors(anchor) {
    const elements = [];
    for (let element = anchor.parentElement; element; element = element.parentElement) {
        elements.push(element);
    }
    return elements;
}
function removeOrphanedSurfaceNodes() {
    for (const orphan of document.querySelectorAll('[data-tauri-native-video-backdrop]'))
        orphan.remove();
    for (const orphan of document.querySelectorAll('[data-tauri-native-video-hole]')) {
        orphan.removeAttribute('data-tauri-native-video-hole');
    }
}
function holeStyle(owner) {
    return `
    [data-tauri-native-video-hole="${owner}"] { background: transparent !important; }
    body[data-tauri-native-video-hole="${owner}"] { position: relative !important; isolation: isolate !important; }
    [${OCCLUDER_ATTRIBUTE}="${owner}"] {
      -webkit-mask-image: var(${MASK_IMAGE_PROPERTY}) !important;
      -webkit-mask-position: var(${MASK_POSITION_PROPERTY}) !important;
      -webkit-mask-size: var(${MASK_SIZE_PROPERTY}) !important;
      -webkit-mask-repeat: no-repeat !important;
      -webkit-mask-origin: border-box !important;
      -webkit-mask-clip: border-box !important;
      -webkit-mask-composite: source-over !important;
      mask-image: var(${MASK_IMAGE_PROPERTY}) !important;
      mask-position: var(${MASK_POSITION_PROPERTY}) !important;
      mask-size: var(${MASK_SIZE_PROPERTY}) !important;
      mask-repeat: no-repeat !important;
      mask-origin: border-box !important;
      mask-clip: border-box !important;
      mask-composite: add !important;
      mask-mode: alpha !important;
    }
  `;
}
function rectFrom(rect) {
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}
function readCornerRadiusStyles(element, computed = getComputedStyle(element)) {
    return [
        computed.borderTopLeftRadius,
        computed.borderTopRightRadius,
        computed.borderBottomRightRadius,
        computed.borderBottomLeftRadius,
    ];
}
function stylesheetMutation(record) {
    if (record.target instanceof HTMLStyleElement)
        return true;
    return [...record.addedNodes, ...record.removedNodes].some((node) => (node instanceof HTMLStyleElement
        || (node instanceof HTMLLinkElement && node.rel === 'stylesheet')));
}
function structuralMutation(record, state) {
    if (record.type !== 'childList')
        return false;
    if (record.target instanceof HTMLElement && state.protectedElements.has(record.target))
        return true;
    return [...record.addedNodes, ...record.removedNodes].some((node) => (node === state.anchor
        || (node instanceof Element && (node.contains(state.anchor)
            || node.matches(`[${VIDEO_CONTROLS_ATTRIBUTE}]`)
            || Boolean(node.querySelector(`[${VIDEO_CONTROLS_ATTRIBUTE}]`))))));
}
function nativeCoordinateMutation(record) {
    if (record.target !== document.documentElement || record.attributeName !== 'style')
        return false;
    return withoutNativeCoordinates(record.oldValue ?? '')
        === withoutNativeCoordinates(document.documentElement.getAttribute('style') ?? '');
}
function withoutNativeCoordinates(style) {
    return style
        .replace(/--tauri-native-video-(?:left|top|right|bottom|width|height)\s*:[^;]*(?:;|$)/gi, '')
        .replace(/\s+/g, '');
}
function mutationContains(record, anchor) {
    if (record.target instanceof Node && record.target.contains(anchor))
        return true;
    return [...record.addedNodes, ...record.removedNodes].some((node) => (node === anchor || (node instanceof Node && node.contains(anchor))));
}
function setStyle(element, property, value) {
    let values = committedStyleValues.get(element);
    if (!values) {
        values = new Map();
        committedStyleValues.set(element, values);
    }
    if (values.get(property) === value)
        return;
    if (element.style.getPropertyValue(property) !== value)
        element.style.setProperty(property, value);
    values.set(property, value);
}
function setProperty(element, property, value) {
    if (element.style.getPropertyValue(property) !== value)
        element.style.setProperty(property, value);
}
function setImportantProperty(element, property, value) {
    if (element.style.getPropertyValue(property) !== value
        || element.style.getPropertyPriority(property) !== 'important') {
        element.style.setProperty(property, value, 'important');
    }
}
function inlineProperty(element, property) {
    return {
        value: element.style.getPropertyValue(property),
        priority: element.style.getPropertyPriority(property),
    };
}
function restoreInlineProperty(element, property, snapshot) {
    if (snapshot.value)
        element.style.setProperty(property, snapshot.value, snapshot.priority);
    else
        element.style.removeProperty(property);
}
function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}
function ancestorClip(rect, ancestor) {
    if (!ancestor.clipsX && !ancestor.clipsY)
        return undefined;
    return {
        left: ancestor.clipsX ? rect.left + ancestor.borderLeft : Number.NEGATIVE_INFINITY,
        top: ancestor.clipsY ? rect.top + ancestor.borderTop : Number.NEGATIVE_INFINITY,
        right: ancestor.clipsX
            ? rect.left + rect.width - ancestor.borderRight
            : Number.POSITIVE_INFINITY,
        bottom: ancestor.clipsY
            ? rect.top + rect.height - ancestor.borderBottom
            : Number.POSITIVE_INFINITY,
    };
}
function intersectBounds(first, second) {
    const left = Math.max(first.left, second.left);
    const top = Math.max(first.top, second.top);
    return {
        left,
        top,
        right: Math.max(left, Math.min(first.right, second.right)),
        bottom: Math.max(top, Math.min(first.bottom, second.bottom)),
    };
}
function innerCornerRadii(ancestor, rect) {
    if (!ancestor.clipsX || !ancestor.clipsY)
        return ZERO_RADII;
    const radii = parseCornerRadii(ancestor.radii, {
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
    });
    return [
        subtractRadius(radii[0], ancestor.borderLeft, ancestor.borderTop),
        subtractRadius(radii[1], ancestor.borderRight, ancestor.borderTop),
        subtractRadius(radii[2], ancestor.borderRight, ancestor.borderBottom),
        subtractRadius(radii[3], ancestor.borderLeft, ancestor.borderBottom),
    ];
}
function subtractRadius(radius, horizontal, vertical) {
    return { x: Math.max(0, radius.x - horizontal), y: Math.max(0, radius.y - vertical) };
}
function parseCornerRadii(styles, bounds) {
    const width = Math.max(0, bounds.right - bounds.left);
    const height = Math.max(0, bounds.bottom - bounds.top);
    return styles.map((style) => {
        const [horizontal = '0', vertical = horizontal] = style.trim().split(/\s+/);
        return {
            x: radiusPixels(horizontal, width),
            y: radiusPixels(vertical, height),
        };
    });
}
function radiusPixels(value, extent) {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed))
        return 0;
    return Math.max(0, value.endsWith('%') ? extent * parsed / 100 : parsed);
}
function radiiForIntersection(bounds, shape, radii) {
    return [
        sameEdge(bounds.left, shape.left) && sameEdge(bounds.top, shape.top) ? radii[0] : ZERO_RADIUS,
        sameEdge(bounds.right, shape.right) && sameEdge(bounds.top, shape.top) ? radii[1] : ZERO_RADIUS,
        sameEdge(bounds.right, shape.right) && sameEdge(bounds.bottom, shape.bottom) ? radii[2] : ZERO_RADIUS,
        sameEdge(bounds.left, shape.left) && sameEdge(bounds.bottom, shape.bottom) ? radii[3] : ZERO_RADIUS,
    ];
}
function mergeIntersectionRadii(previousBounds, previousRadii, bounds, shape, shapeRadii) {
    const carried = radiiForIntersection(bounds, previousBounds, previousRadii);
    const introduced = radiiForIntersection(bounds, shape, shapeRadii);
    return carried.map((radius, index) => ({
        x: Math.max(radius.x, introduced[index].x),
        y: Math.max(radius.y, introduced[index].y),
    }));
}
function sameEdge(first, second) {
    return Math.abs(first - second) < 0.01;
}
function cornerPanels(bounds, radii) {
    return [
        { left: bounds.left, top: bounds.top, width: radii[0].x, height: radii[0].y },
        { left: bounds.right - radii[1].x, top: bounds.top, width: radii[1].x, height: radii[1].y },
        {
            left: bounds.right - radii[2].x,
            top: bounds.bottom - radii[2].y,
            width: radii[2].x,
            height: radii[2].y,
        },
        { left: bounds.left, top: bounds.bottom - radii[3].y, width: radii[3].x, height: radii[3].y },
    ];
}
function cornerClipPath(outer, center, startDegrees, endDegrees) {
    const points = [outer];
    for (let step = 0; step <= 8; step += 1) {
        const angle = (startDegrees + (endDegrees - startDegrees) * step / 8) * Math.PI / 180;
        points.push([
            center[0] + 100 * Math.cos(angle),
            center[1] + 100 * Math.sin(angle),
        ]);
    }
    return `polygon(${points.map(([x, y]) => `${cleanPercent(x)}% ${cleanPercent(y)}%`).join(',')})`;
}
function cleanPercent(value) {
    if (Math.abs(value) < 0.0001)
        return 0;
    if (Math.abs(value - 100) < 0.0001)
        return 100;
    return Math.round(value * 1_000) / 1_000;
}
function clipsOverflow(value) {
    return value === 'hidden' || value === 'clip' || value === 'scroll' || value === 'auto';
}
function hasVisibleBackground(computed) {
    const image = computed.backgroundImage.trim();
    if (image && image !== 'none')
        return true;
    const color = computed.backgroundColor.trim().toLowerCase();
    if (!color || color === 'transparent')
        return false;
    if (/\/\s*0(?:\.0+)?\s*\)$/.test(color))
        return false;
    if (/rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/.test(color))
        return false;
    return true;
}
function cssPixels(value) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
}
const ZERO_RADIUS = Object.freeze({ x: 0, y: 0 });
const ZERO_RADII = Object.freeze([
    ZERO_RADIUS,
    ZERO_RADIUS,
    ZERO_RADIUS,
    ZERO_RADIUS,
]);
const ZERO_RADIUS_STYLES = Object.freeze(['0px', '0px', '0px', '0px']);
const CORNER_CLIP_PATHS = Object.freeze([
    cornerClipPath([0, 0], [100, 100], -90, -180),
    cornerClipPath([100, 0], [0, 100], -90, 0),
    cornerClipPath([100, 100], [0, 0], 90, 0),
    cornerClipPath([0, 100], [100, 0], 90, 180),
]);
const NATIVE_VIDEO_CSS_PROPERTIES = [
    '--tauri-native-video-left',
    '--tauri-native-video-top',
    '--tauri-native-video-right',
    '--tauri-native-video-bottom',
    '--tauri-native-video-width',
    '--tauri-native-video-height',
];
const committedStyleValues = new WeakMap();
const OCCLUDER_ATTRIBUTE = 'data-tauri-native-video-occluder';
const MASK_IMAGE_PROPERTY = '--tauri-native-video-mask-image';
const MASK_POSITION_PROPERTY = '--tauri-native-video-mask-position';
const MASK_SIZE_PROPERTY = '--tauri-native-video-mask-size';

const COMMAND$1 = 'plugin:video|';
/**
 * Increment only for a backward-incompatible native command, payload,
 * response, or serialized-error change. Additive diagnostics and capabilities
 * remain compatible at the same protocol version.
 */
const TAURI_VIDEO_PROTOCOL_VERSION = 1;
const TAURI_VIDEO_PACKAGE_NAME = '@get-air/video-tauri';
// Kept explicit so diagnostics work in browsers. A focused test enforces that
// this value cannot drift from package.json during a version bump.
const TAURI_VIDEO_PACKAGE_VERSION = '0.3.0';
let verifiedProtocol;
/** Read npm-adapter and native-crate identity without opening a player. */
async function getTauriVideoDiagnostics() {
    const native = decodeNativeDiagnostics(await invoke(`${COMMAND$1}native_diagnostics`));
    return {
        ...native,
        packageName: TAURI_VIDEO_PACKAGE_NAME,
        packageVersion: TAURI_VIDEO_PACKAGE_VERSION,
    };
}
/**
 * Verify the JS/Rust wire contract before any stateful native command runs.
 * Missing diagnostic support identifies an older, incompatible Rust plugin.
 */
function verifyTauriVideoProtocol() {
    if (verifiedProtocol)
        return verifiedProtocol;
    const attempt = verifyTauriVideoProtocolUncached().catch((error) => {
        // A transient invoke or startup-order failure must not poison later
        // attachments. Only successful compatibility checks are cached.
        if (verifiedProtocol === attempt)
            verifiedProtocol = undefined;
        throw error;
    });
    verifiedProtocol = attempt;
    return attempt;
}
async function verifyTauriVideoProtocolUncached() {
    let diagnostics;
    try {
        diagnostics = await getTauriVideoDiagnostics();
    }
    catch (cause) {
        throw await protocolMismatch({
            message: `${TAURI_VIDEO_PACKAGE_NAME}@${TAURI_VIDEO_PACKAGE_VERSION} could not verify the native video protocol. Update @get-air/video-tauri and tauri-plugin-video to a compatible pair.`,
            cause: errorMessage$1(cause),
        });
    }
    if (diagnostics.protocolVersion !== TAURI_VIDEO_PROTOCOL_VERSION) {
        throw await protocolMismatch({
            actualProtocolVersion: diagnostics.protocolVersion,
            crateName: diagnostics.crateName,
            crateVersion: diagnostics.crateVersion,
            message: `${TAURI_VIDEO_PACKAGE_NAME}@${TAURI_VIDEO_PACKAGE_VERSION} expects native video protocol ${TAURI_VIDEO_PROTOCOL_VERSION}, but ${diagnostics.crateName}@${diagnostics.crateVersion} reports ${diagnostics.protocolVersion}. Update the npm package and Rust crate to a compatible pair.`,
        });
    }
    return diagnostics;
}
async function protocolMismatch(details) {
    // Keep Effect out of the successful Promise entrypoint. The schema-backed
    // error module is loaded only when compatibility validation fails.
    const { VideoNativeProtocolMismatchError } = await import('./protocol-error-B02ERJIS.js');
    return markVideoPlayerError(new VideoNativeProtocolMismatchError({
        expectedProtocolVersion: TAURI_VIDEO_PROTOCOL_VERSION,
        packageName: TAURI_VIDEO_PACKAGE_NAME,
        packageVersion: TAURI_VIDEO_PACKAGE_VERSION,
        ...details,
    }));
}
function decodeNativeDiagnostics(value) {
    if (!isRecord(value)
        || !Number.isInteger(value.protocolVersion)
        || typeof value.crateName !== 'string'
        || value.crateName.length === 0
        || typeof value.crateVersion !== 'string'
        || value.crateVersion.length === 0) {
        throw new TypeError('native_diagnostics returned an invalid response');
    }
    return {
        protocolVersion: value.protocolVersion,
        crateName: value.crateName,
        crateVersion: value.crateVersion,
    };
}
function isRecord(value) {
    return typeof value === 'object' && value !== null;
}
function errorMessage$1(error) {
    if (error instanceof Error)
        return error.message;
    if (typeof error === 'string')
        return error;
    if (isRecord(error) && typeof error.message === 'string')
        return error.message;
    return String(error);
}

const COMMAND = 'plugin:video|';
/** @internal Raw Tauri backend factory used by the public adapter. */
async function attachTauriBackend$1(element, options) {
    if (!(element instanceof HTMLVideoElement)) {
        throw new TypeError('attachVideo requires an HTMLVideoElement');
    }
    if (!/Android|Linux|Windows|Macintosh/i.test(navigator.userAgent)) {
        throw new Error('Native video playback is currently supported only on Android, Linux, Windows, and macOS');
    }
    await verifyTauriVideoProtocol();
    const controller = new NativeSurfaceVideoController(element, options);
    try {
        await controller.start();
        return controller;
    }
    catch (error) {
        await controller.destroy().catch(() => undefined);
        throw error;
    }
}
let nativeSurfaceSequence = 0;
const nativeMediaElementStates = new WeakMap();
class NativeSurfaceVideoController extends EventTarget {
    element;
    #options;
    #snapshot;
    #media = { seekable: true, live: false, tracks: [], chapters: [] };
    #timer;
    #visibilityObserver;
    #intersectionVisible = true;
    #suspendedForVisibility = false;
    #requestedPlaying;
    #visibilityMutation = Promise.resolve();
    #resize;
    #layoutFrame;
    #layoutInFlight = false;
    #layoutDirty = false;
    #scrollTargets = [];
    #compositor;
    #stopCompositorObserver;
    #controlCleanups = new Set();
    #lastLayout;
    #pendingSeek;
    #polling = false;
    #destroyed = false;
    #volume = 1;
    #muted = false;
    #removeAbortListener;
    #sessionKey = globalThis.crypto?.randomUUID?.()
        ?? `native-${Date.now()}-${++nativeSurfaceSequence}`;
    #sessionId = `${nativePlatform()}-native-surface-${this.#sessionKey}`;
    constructor(element, options) {
        super();
        this.element = element;
        this.#options = options;
        const initialVolume = Number(element.volume);
        this.#volume = Number.isFinite(initialVolume)
            ? Math.min(1, Math.max(0, initialVolume))
            : 1;
        this.#muted = Boolean(element.muted);
        this.#requestedPlaying = options.autoplay ?? false;
    }
    get sessionId() { return this.#sessionId; }
    get capabilities() {
        const completeVideoGeometry = this.#supportsCompleteVideoGeometry();
        return {
            backend: 'tauri',
            containers: 'platform',
            codecs: 'platform',
            drm: 'platform',
            hdr: 'platform',
            playbackRate: false,
            volume: true,
            // GStreamer can preserve or stretch the aspect ratio, but its current
            // sinks cannot implement the common API's crop-to-cover mode.
            videoFit: completeVideoGeometry,
            videoZoom: completeVideoGeometry,
            audioTrackSelection: true,
            subtitleTrackSelection: true,
            customHeaders: true,
            frameAccurateSeeking: false,
        };
    }
    get media() { return this.#media; }
    get tracks() { return this.#media.tracks; }
    on(type, listener, options) {
        const eventListener = listener;
        this.addEventListener(type, eventListener, options);
        return () => this.removeEventListener(type, eventListener, options);
    }
    async start() {
        if (this.#options.signal?.aborted)
            throw this.#options.signal.reason;
        this.#claimMediaElement();
        this.#claimCssSurface();
        if (this.#options.controlRegions)
            this.registerControls(this.#options.controlRegions);
        this.element.style.visibility = 'hidden';
        const source = typeof this.#options.source === 'string'
            ? { uri: this.#options.source }
            : this.#options.source;
        const { layout, frame } = this.#measureLayout();
        this.#lastLayout = layout;
        try {
            this.#snapshot = await invoke(`${COMMAND}native_open`, {
                payload: {
                    protocolVersion: TAURI_VIDEO_PROTOCOL_VERSION,
                    packageVersion: TAURI_VIDEO_PACKAGE_VERSION,
                    sessionKey: this.#sessionKey,
                    ...source,
                    ...layout,
                    autoplay: this.#options.autoplay ?? false,
                    volume: this.#volume,
                    muted: this.#muted,
                    ...nativeOpenSettings(this.#options),
                },
            });
        }
        catch (error) {
            await invoke(`${COMMAND}native_close`, {
                payload: { sessionKey: this.#sessionKey },
            }).catch(() => undefined);
            if (this.#removeMediaFacade())
                this.element.style.removeProperty('visibility');
            this.#releaseCssSurface();
            if (error instanceof Error) throw error;
            const detail = error && typeof error === 'object' ? (typeof error.message === 'string' ? error.message : JSON.stringify(error)) : String(error);
            const wrapped = new Error(detail);
            wrapped.cause = error;
            throw wrapped;
        }
        if (!this.#ownsMediaElement()) {
            await invoke(`${COMMAND}native_close`, {
                payload: { sessionKey: this.#sessionKey },
            }).catch(() => undefined);
            throw new DOMException('native video controller was superseded', 'AbortError');
        }
        // Keep the WebView aperture closed until the native host confirms that its
        // surface is in place. Publishing first exposes a frame of the native base
        // whenever GTK and WebKit commit scroll/resize frames at different times.
        this.#publishCssLayout(frame);
        this.#updateMedia(this.#snapshot);
        this.#installMediaFacade();
        this.element.dispatchEvent(new Event('loadedmetadata'));
        this.element.dispatchEvent(new Event('durationchange'));
        this.element.dispatchEvent(new Event('progress'));
        this.element.dispatchEvent(new Event('canplay'));
        if (this.#snapshot.playing) {
            this.element.dispatchEvent(new Event('play'));
            this.element.dispatchEvent(new Event('playing'));
        }
        this.#resize = new ResizeObserver(() => this.#requestLayout());
        this.#resize.observe(this.element);
        this.#stopCompositorObserver = this.#compositor?.observe((backgroundChanged) => {
            if (backgroundChanged)
                this.#compositor?.refresh();
            this.#requestLayout();
        });
        this.#scrollTargets = nativeScrollTargets(this.element);
        for (const target of this.#scrollTargets) {
            target.addEventListener('scroll', this.#handleViewportChange, { capture: true, passive: true });
        }
        window.addEventListener('wheel', this.#handleViewportChange, { capture: true, passive: true });
        window.addEventListener('resize', this.#handleViewportChange, { passive: true });
        window.visualViewport?.addEventListener('scroll', this.#handleViewportChange, { passive: true });
        window.visualViewport?.addEventListener('resize', this.#handleViewportChange, { passive: true });
        this.#requestLayout();
        this.#startPolling();
        if (this.#options.suspendWhenHidden ?? true) {
            this.#visibilityObserver = new IntersectionObserver(([entry]) => {
                this.#intersectionVisible = entry.isIntersecting;
                this.#queueVisibilitySync();
            });
            this.#visibilityObserver.observe(this.element);
            document.addEventListener('visibilitychange', this.#handleDocumentVisibility);
            this.#queueVisibilitySync();
        }
        if (this.#options.signal?.aborted)
            throw this.#options.signal.reason;
        this.#bindAbortSignal();
    }
    async play() {
        this.#requestedPlaying = true;
        if (this.#suspendedForVisibility) {
            this.element.dispatchEvent(new Event('play'));
            return;
        }
        this.#acceptSnapshot(await this.#control('play'));
        this.#stopPolling();
        this.#startPolling();
        this.element.dispatchEvent(new Event('play'));
        this.element.dispatchEvent(new Event('playing'));
    }
    pause() {
        this.#requestedPlaying = false;
        this.#runDetached(this.#control('pause').then((snapshot) => {
            this.#acceptSnapshot(snapshot);
            this.element.dispatchEvent(new Event('pause'));
        }));
    }
    async setVolume(volume) {
        const clamped = Math.min(1, Math.max(0, volume));
        this.#volume = clamped;
        this.#acceptSnapshot(await this.#control('volume', this.#muted ? 0 : clamped));
        this.element.dispatchEvent(new Event('volumechange'));
    }
    async setPlaybackRate(_rate) {
        // Keep the normal Tauri entrypoint free of Effect's runtime cost. The
        // common typed error is loaded only when an unsupported operation is used.
        const { VideoFeatureUnavailableError } = await import('@get-air/video/effect');
        throw new VideoFeatureUnavailableError({
            backend: 'tauri',
            feature: 'playbackRate',
            message: 'The Tauri native engines do not expose portable playback-rate changes',
        });
    }
    async seek(positionSeconds) {
        if (!Number.isFinite(positionSeconds) || positionSeconds < 0) {
            throw new RangeError('positionSeconds must be a finite, non-negative number');
        }
        const wasPlaying = this.#snapshot?.playing ?? false;
        const target = Math.min(this.#snapshot?.durationSeconds || Number.POSITIVE_INFINITY, positionSeconds);
        this.#pendingSeek = { target, deadline: performance.now() + 30_000 };
        if (this.#snapshot) {
            this.#snapshot = { ...this.#snapshot, currentTimeSeconds: target };
        }
        this.element.dispatchEvent(new Event('seeking'));
        this.dispatchEvent(new CustomEvent('timeupdate', {
            detail: { currentTime: target },
        }));
        this.element.dispatchEvent(new Event('timeupdate'));
        try {
            const snapshot = this.#acceptSnapshot(await this.#control('seek', target));
            this.#updateMedia(snapshot);
            // A seek to the end can make the native backend pause synchronously.
            // Since #acceptSnapshot has already published that state, the next poll
            // cannot detect the playing -> paused edge. Mirror it here so headed
            // controls (for example media-chrome) immediately switch to Play.
            if (wasPlaying && !snapshot.playing) {
                this.element.dispatchEvent(new Event('pause'));
            }
        }
        catch (error) {
            this.#pendingSeek = undefined;
            throw error;
        }
        finally {
            this.element.dispatchEvent(new Event('seeked'));
        }
    }
    async selectTrack(kind, trackId) {
        if (trackId !== undefined) {
            const selected = this.#snapshot?.tracks.find((track) => track.id === trackId && track.kind === kind);
            if (!selected)
                throw new Error(`Unknown ${kind} track: ${trackId}`);
            this.#acceptSnapshot(await this.#control('track', 0, selected.index));
        }
        else if (kind === 'subtitle') {
            const active = this.#media.tracks.find((track) => track.kind === kind && track.selected);
            if (active)
                this.#acceptSnapshot(await this.#control('deselectTrack', 0, active.streamIndex));
        }
        else {
            const { VideoFeatureUnavailableError } = await import('@get-air/video/effect');
            throw new VideoFeatureUnavailableError({
                backend: 'tauri',
                feature: `${kind}TrackDisable`,
                message: `The Tauri native engines cannot disable the selected ${kind} track through the common API`,
            });
        }
        for (const track of this.#media.tracks) {
            if (track.kind === kind)
                track.selected = track.id === trackId;
        }
        this.dispatchEvent(new CustomEvent('trackchange', { detail: { kind, trackId } }));
    }
    async stats() {
        const snapshot = await invoke(`${COMMAND}native_stats`, {
            payload: { sessionKey: this.#sessionKey },
        });
        this.#acceptSnapshot(snapshot);
        return {
            sessionId: this.sessionId,
            encodedBytesBuffered: snapshot.encodedBytesBuffered ?? 0,
            bufferedAheadSeconds: Math.max(0, snapshot.bufferedSeconds - snapshot.currentTimeSeconds),
            hardwareBackend: snapshot.hardwareBackend || (/Android/i.test(navigator.userAgent)
                ? 'android-mediaplayer-surface'
                : 'gstreamer-va-gl-gtk'),
            decodedFrameCopies: 0,
            droppedFrames: snapshot.droppedFrames ?? 0,
            averageFrameProcessingUs: snapshot.averageFrameProcessingUs,
            videoCodec: snapshot.tracks.find((track) => track.kind === 'video' && track.selected)?.codec,
            audioCodec: snapshot.tracks.find((track) => track.kind === 'audio' && track.selected)?.codec,
            visible: true,
            playing: snapshot.playing,
        };
    }
    bufferedAhead() {
        if (!this.#snapshot)
            return 0;
        return Math.max(0, this.#snapshot.bufferedSeconds - this.#snapshot.currentTimeSeconds);
    }
    playbackQuality() {
        return {
            presentedFrames: this.#snapshot?.presentedFrames ?? 0,
            mediaTimeSeconds: this.#snapshot?.currentTimeSeconds,
            measuredFps: this.#snapshot?.measuredFps ?? 0,
            totalVideoFrames: (this.#snapshot?.presentedFrames ?? 0) + (this.#snapshot?.droppedFrames ?? 0),
            droppedVideoFrames: this.#snapshot?.droppedFrames ?? 0,
            droppedFramePercent: this.#snapshot?.presentedFrames
                ? 100 * (this.#snapshot.droppedFrames ?? 0)
                    / (this.#snapshot.presentedFrames + (this.#snapshot.droppedFrames ?? 0))
                : 0,
        };
    }
    refreshLayout() {
        this.#requestLayout();
    }
    async setVideoFit(mode) {
        if (mode === 'cover' && !this.#supportsCompleteVideoGeometry()) {
            const { VideoFeatureUnavailableError } = await import('@get-air/video/effect');
            throw new VideoFeatureUnavailableError({
                backend: 'tauri',
                feature: 'videoFit',
                message: 'The active GStreamer sink cannot crop video to the common cover fit mode',
            });
        }
        this.#acceptSnapshot(await this.#control(mode === 'cover' ? 'crop' : mode));
    }
    async setVideoZoom(scale) {
        if (!this.#supportsCompleteVideoGeometry()) {
            const { VideoFeatureUnavailableError } = await import('@get-air/video/effect');
            throw new VideoFeatureUnavailableError({
                backend: 'tauri',
                feature: 'videoZoom',
                message: 'The active GStreamer sink does not expose portable video-surface zoom',
            });
        }
        this.#acceptSnapshot(await this.#control('zoom', Math.min(2, Math.max(1, scale))));
    }
    registerControls(target) {
        const unregister = registerVideoControls(target);
        let active = true;
        const cleanup = () => {
            if (!active)
                return;
            active = false;
            this.#controlCleanups.delete(cleanup);
            unregister();
        };
        this.#controlCleanups.add(cleanup);
        if (this.#snapshot)
            this.#requestLayout();
        return cleanup;
    }
    async destroy() {
        if (this.#destroyed)
            return;
        this.#destroyed = true;
        this.#removeAbortListener?.();
        this.#removeAbortListener = undefined;
        this.#stopPolling();
        this.#visibilityObserver?.disconnect();
        document.removeEventListener('visibilitychange', this.#handleDocumentVisibility);
        if (this.#layoutFrame !== undefined)
            cancelAnimationFrame(this.#layoutFrame);
        this.#resize?.disconnect();
        this.#stopCompositorObserver?.();
        this.#stopCompositorObserver = undefined;
        for (const target of this.#scrollTargets) {
            target.removeEventListener('scroll', this.#handleViewportChange, true);
        }
        this.#scrollTargets = [];
        window.removeEventListener('wheel', this.#handleViewportChange, true);
        window.removeEventListener('resize', this.#handleViewportChange);
        window.visualViewport?.removeEventListener('scroll', this.#handleViewportChange);
        window.visualViewport?.removeEventListener('resize', this.#handleViewportChange);
        for (const cleanup of [...this.#controlCleanups])
            cleanup();
        await invoke(`${COMMAND}native_close`, {
            payload: { sessionKey: this.#sessionKey },
        }).catch(() => undefined);
        if (this.#removeMediaFacade()) {
            // Preserve the facade's final audio state on the real HTMLMediaElement so
            // a replacement controller/source starts from the same user preference.
            this.element.volume = this.#volume;
            this.element.muted = this.#muted;
            this.element.style.removeProperty('visibility');
        }
        this.#releaseCssSurface();
    }
    async #control(action, value = 0, index = -1) {
        return invoke(`${COMMAND}native_control`, {
            // Session ownership prevents delayed cleanup from a prior React render
            // from controlling the replacement native player.
            payload: { sessionKey: this.#sessionKey, action, value, index },
        });
    }
    async #poll() {
        if (this.#destroyed || this.#polling || this.#suspendedForVisibility)
            return;
        // Safety net for layout changes caused by transforms, programmatic scroll,
        // or WebKit builds that omit an element-scroll event from the window path.
        // The geometry comparison prevents unchanged layouts from crossing IPC.
        this.#requestLayout();
        this.#polling = true;
        try {
            const previous = this.#snapshot;
            const snapshot = await invoke(`${COMMAND}native_stats`, {
                payload: { sessionKey: this.#sessionKey },
            });
            const visibleSnapshot = this.#acceptSnapshot(snapshot);
            this.#updateMedia(visibleSnapshot);
            this.dispatchEvent(new CustomEvent('timeupdate', {
                detail: { currentTime: visibleSnapshot.currentTimeSeconds },
            }));
            this.dispatchEvent(new CustomEvent('bufferprogress', {
                detail: { bufferedAhead: this.bufferedAhead() },
            }));
            this.element.dispatchEvent(new Event('timeupdate'));
            if (previous?.bufferedSeconds !== snapshot.bufferedSeconds) {
                this.element.dispatchEvent(new Event('progress'));
            }
            if (previous?.durationSeconds !== snapshot.durationSeconds) {
                this.element.dispatchEvent(new Event('durationchange'));
            }
            if (previous?.playing !== snapshot.playing) {
                this.element.dispatchEvent(new Event(snapshot.playing ? 'play' : 'pause'));
                if (snapshot.playing)
                    this.element.dispatchEvent(new Event('playing'));
            }
            const wasEnded = Boolean(previous
                && previous.durationSeconds > 0
                && previous.currentTimeSeconds >= previous.durationSeconds);
            const isEnded = snapshot.durationSeconds > 0
                && snapshot.currentTimeSeconds >= snapshot.durationSeconds;
            if (!wasEnded && isEnded) {
                this.#requestedPlaying = false;
                this.element.dispatchEvent(new Event('ended'));
            }
        }
        catch (error) {
            if (!this.#destroyed)
                this.dispatchEvent(new CustomEvent('error', { detail: normalizeError(error) }));
        }
        finally {
            this.#polling = false;
        }
    }
    #updateMedia(snapshot) {
        this.#media.durationSeconds = snapshot.durationSeconds;
        this.#media.seekable = true;
        this.#media.live = false;
        this.#media.container = snapshot.container ?? 'unknown';
        const tracksChanged = snapshot.tracks.length !== this.#media.tracks.length
            || snapshot.tracks.some((track, index) => {
                const cached = this.#media.tracks[index];
                return !cached
                    || cached.id !== track.id
                    || cached.kind !== track.kind
                    || cached.streamIndex !== track.index
                    || cached.codec !== track.codec
                    || cached.label !== track.label
                    || cached.language !== track.language
                    || cached.selected !== track.selected
                    || (track.kind === 'video' && (cached.width !== snapshot.videoWidth || cached.height !== snapshot.videoHeight));
            });
        if (tracksChanged) {
            this.#media.tracks = snapshot.tracks.map((track) => ({
                id: track.id,
                kind: track.kind,
                streamIndex: track.index,
                codec: track.codec,
                caps: track.codec,
                label: track.label,
                language: track.language,
                selected: track.selected,
                default: false,
                forced: false,
                width: track.kind === 'video' ? snapshot.videoWidth : undefined,
                height: track.kind === 'video' ? snapshot.videoHeight : undefined,
            }));
        }
    }
    #acceptSnapshot(snapshot) {
        const pending = this.#pendingSeek;
        if (!pending) {
            this.#snapshot = snapshot;
            return snapshot;
        }
        const reachedTarget = Math.abs(snapshot.currentTimeSeconds - pending.target) <= 1;
        if (reachedTarget || performance.now() >= pending.deadline) {
            this.#pendingSeek = undefined;
            this.#snapshot = snapshot;
            return snapshot;
        }
        const optimistic = { ...snapshot, currentTimeSeconds: pending.target };
        this.#snapshot = optimistic;
        return optimistic;
    }
    #installMediaFacade() {
        const state = nativeMediaElementStates.get(this.element);
        if (!state || state.owner !== this.#sessionKey)
            return;
        const source = typeof this.#options.source === 'string'
            ? this.#options.source
            : this.#options.source.uri;
        const define = (key, descriptor) => {
            if (!state.originals.has(key)) {
                state.originals.set(key, Object.getOwnPropertyDescriptor(this.element, key));
            }
            Object.defineProperty(this.element, key, { configurable: true, ...descriptor });
        };
        const ranges = (end) => ({
            length: end > 0 ? 1 : 0,
            start: (index) => {
                if (index !== 0 || end <= 0)
                    throw new DOMException('Index out of bounds', 'IndexSizeError');
                return 0;
            },
            end: (index) => {
                if (index !== 0 || end <= 0)
                    throw new DOMException('Index out of bounds', 'IndexSizeError');
                return end;
            },
        });
        define('play', { value: () => this.play() });
        define('pause', { value: () => this.pause() });
        define('currentTime', {
            get: () => this.#snapshot?.currentTimeSeconds ?? 0,
            set: (value) => { this.#runDetached(this.seek(Number(value))); },
        });
        define('duration', { get: () => this.#snapshot?.durationSeconds ?? Number.NaN });
        define('paused', { get: () => !this.#requestedPlaying });
        define('ended', {
            get: () => Boolean(this.#snapshot
                && this.#snapshot.durationSeconds > 0
                && this.#snapshot.currentTimeSeconds >= this.#snapshot.durationSeconds),
        });
        define('volume', {
            get: () => this.#volume,
            set: (value) => { this.#runDetached(this.setVolume(Number(value))); },
        });
        define('muted', {
            get: () => this.#muted,
            set: (value) => {
                this.#muted = Boolean(value);
                this.#runDetached(this.#control('volume', this.#muted ? 0 : this.#volume).then((snapshot) => {
                    this.#acceptSnapshot(snapshot);
                }));
                this.element.dispatchEvent(new Event('volumechange'));
            },
        });
        define('buffered', { get: () => ranges(this.#snapshot?.bufferedSeconds ?? 0) });
        define('seekable', { get: () => ranges(this.#snapshot?.durationSeconds ?? 0) });
        define('readyState', { get: () => this.#snapshot ? HTMLMediaElement.HAVE_ENOUGH_DATA : HTMLMediaElement.HAVE_NOTHING });
        define('networkState', { get: () => this.#snapshot ? HTMLMediaElement.NETWORK_IDLE : HTMLMediaElement.NETWORK_LOADING });
        define('currentSrc', { get: () => source });
        define('videoWidth', { get: () => this.#snapshot?.videoWidth ?? 0 });
        define('videoHeight', { get: () => this.#snapshot?.videoHeight ?? 0 });
    }
    #removeMediaFacade() {
        const state = nativeMediaElementStates.get(this.element);
        if (!state || state.owner !== this.#sessionKey)
            return false;
        for (const [key, descriptor] of state.originals) {
            if (descriptor)
                Object.defineProperty(this.element, key, descriptor);
            else
                delete this.element[key];
        }
        nativeMediaElementStates.delete(this.element);
        return true;
    }
    #measureLayout() {
        const rect = this.element.getBoundingClientRect();
        // Android SurfaceView layout uses physical pixels; GTK Fixed uses logical
        // coordinates, which match getBoundingClientRect directly.
        const android = /Android/i.test(navigator.userAgent);
        const scale = android ? (window.devicePixelRatio || 1) : 1;
        const surface = {
            ...snapNativeSurfaceLayout(rect, android, scale),
            scrollX: android ? Math.round(window.scrollX * scale) : 0,
            scrollY: android ? Math.round(window.scrollY * scale) : 0,
        };
        const frame = this.#compositor?.measure(surface, scale) ?? {
            bounds: { left: 0, top: 0, right: 0, bottom: 0 },
            width: 0,
            height: 0,
            radii: [
                { x: 0, y: 0 },
                { x: 0, y: 0 },
                { x: 0, y: 0 },
                { x: 0, y: 0 },
            ],
            ancestors: [],
            occluders: [],
            overlays: [],
        };
        const layout = {
            ...surface,
            ...(nativePlatform() === 'windows' ? {
                surfaceAperture: {
                    left: frame.bounds.left,
                    top: frame.bounds.top,
                    width: Math.max(0, frame.bounds.right - frame.bounds.left),
                    height: Math.max(0, frame.bounds.bottom - frame.bounds.top),
                    radiusX: Math.max(...frame.radii.map(({ x }) => x)),
                    radiusY: Math.max(...frame.radii.map(({ y }) => y)),
                },
                surfaceOverlays: frame.overlays,
            } : undefined),
        };
        return { layout, frame };
    }
    #claimCssSurface() {
        if (this.#options.surfaceMode === 'transparent-canvas')
            return;
        this.#compositor = new NativeSurfaceCompositor(this.#sessionKey, this.element);
    }
    #claimMediaElement() {
        const state = nativeMediaElementStates.get(this.element);
        if (state)
            state.owner = this.#sessionKey;
        else
            nativeMediaElementStates.set(this.element, {
                owner: this.#sessionKey,
                originals: new Map(),
            });
    }
    #ownsMediaElement() {
        return nativeMediaElementStates.get(this.element)?.owner === this.#sessionKey;
    }
    #publishCssLayout(frame) {
        this.#compositor?.commit(frame);
    }
    #releaseCssSurface() {
        this.#compositor?.release();
        this.#compositor = undefined;
    }
    #bindAbortSignal() {
        const signal = this.#options.signal;
        if (!signal)
            return;
        const abort = () => this.#runDetached(this.destroy());
        signal.addEventListener('abort', abort, { once: true });
        this.#removeAbortListener = () => signal.removeEventListener('abort', abort);
    }
    #runDetached(operation) {
        void operation.catch((error) => this.#publishError(error));
    }
    #publishError(error) {
        if (!this.#destroyed) {
            this.dispatchEvent(new CustomEvent('error', { detail: normalizeError(error) }));
        }
    }
    #supportsCompleteVideoGeometry() {
        if (/Android/i.test(navigator.userAgent))
            return true;
        if (!/Linux|Macintosh/i.test(navigator.userAgent))
            return false;
        return this.#options.nativeBackend === 'mpv'
            || /\bmpv\b/i.test(this.#snapshot?.hardwareBackend ?? '');
    }
    #handleViewportChange = () => {
        this.#requestLayout();
    };
    #handleDocumentVisibility = () => {
        this.#queueVisibilitySync();
    };
    #startPolling() {
        if (this.#timer === undefined && !this.#destroyed && !this.#suspendedForVisibility) {
            this.#schedulePoll(0);
        }
    }
    #schedulePoll(delayMs) {
        if (this.#timer !== undefined || this.#destroyed || this.#suspendedForVisibility)
            return;
        this.#timer = window.setTimeout(async () => {
            this.#timer = undefined;
            await this.#poll();
            this.#schedulePoll(this.#requestedPlaying ? 250 : 1_000);
        }, delayMs);
    }
    #stopPolling() {
        if (this.#timer !== undefined) {
            clearTimeout(this.#timer);
            this.#timer = undefined;
        }
    }
    #queueVisibilitySync() {
        this.#visibilityMutation = this.#visibilityMutation
            .catch(() => undefined)
            .then(() => this.#syncVisibility())
            .catch((error) => {
            if (!this.#destroyed) {
                this.dispatchEvent(new CustomEvent('error', { detail: normalizeError(error) }));
            }
        });
    }
    async #syncVisibility() {
        if (this.#destroyed || !(this.#options.suspendWhenHidden ?? true))
            return;
        const visible = this.#intersectionVisible && document.visibilityState === 'visible';
        if (!visible && !this.#suspendedForVisibility) {
            this.#suspendedForVisibility = true;
            this.#stopPolling();
            if (this.#requestedPlaying)
                await this.#control('pause');
            return;
        }
        if (visible && this.#suspendedForVisibility) {
            this.#suspendedForVisibility = false;
            this.#requestLayout();
            this.#startPolling();
            if (this.#requestedPlaying) {
                this.#acceptSnapshot(await this.#control('play'));
            }
        }
    }
    #requestLayout() {
        if (this.#destroyed)
            return;
        this.#layoutDirty = true;
        if (this.#layoutFrame !== undefined || this.#layoutInFlight)
            return;
        this.#layoutFrame = requestAnimationFrame(() => {
            this.#layoutFrame = undefined;
            void this.#flushLayout();
        });
    }
    async #flushLayout() {
        if (this.#destroyed || this.#layoutInFlight)
            return;
        this.#layoutInFlight = true;
        try {
            if (!this.#layoutDirty)
                return;
            this.#layoutDirty = false;
            const { layout, frame } = this.#measureLayout();
            if (sameNativeSurfacePosition(layout, this.#lastLayout, /Android/i.test(navigator.userAgent))) {
                // Viewport bounds can change without moving the anchor. Refresh the
                // surrounding panels while keeping the already-aligned aperture.
                this.#publishCssLayout(frame);
                return;
            }
            await invoke(`${COMMAND}native_layout`, {
                payload: { sessionKey: this.#sessionKey, ...layout },
            });
            this.#lastLayout = layout;
            // This is deliberately after native_layout. The native player may be
            // briefly hidden by the old aperture, but an unsynchronised move can
            // never reveal the transparent window beneath it.
            this.#publishCssLayout(frame);
        }
        catch (error) {
            if (!this.#destroyed) {
                this.dispatchEvent(new CustomEvent('error', { detail: normalizeError(error) }));
            }
        }
        finally {
            this.#layoutInFlight = false;
            if (this.#layoutDirty && !this.#destroyed)
                this.#requestLayout();
        }
    }
}
function nativeScrollTargets(anchor) {
    const targets = new Set([window, document]);
    for (let element = anchor.parentElement; element; element = element.parentElement) {
        targets.add(element);
    }
    return [...targets];
}
function nativeOpenSettings(options) {
    const userAgent = navigator.userAgent;
    const android = /Android/i.test(userAgent);
    const linux = /Linux/i.test(userAgent) && !android;
    const windows = /Windows/i.test(userAgent);
    const macos = /Macintosh|Mac OS X/i.test(userAgent) && !android;
    const tv = options.deviceProfile === 'tv'
        || ((options.deviceProfile === undefined || options.deviceProfile === 'auto')
            && /\bTV\b|AFT|BRAVIA|SHIELD|GoogleTV/i.test(userAgent));
    const androidBase = options.platform?.android;
    const androidOptions = android
        ? { ...androidBase, ...(tv ? options.platform?.androidTv : undefined) }
        : undefined;
    const buffer = androidOptions?.buffer
        ?? (linux ? options.platform?.linux?.buffer : undefined)
        ?? (windows ? options.platform?.windows?.buffer : undefined)
        ?? (macos ? options.platform?.macos?.buffer : undefined);
    return {
        backend: nativeBackend(options),
        minBufferMs: secondsToMilliseconds(buffer?.minSeconds),
        maxBufferMs: secondsToMilliseconds(buffer?.maxSeconds),
        playbackBufferMs: secondsToMilliseconds(buffer?.playSeconds),
        rebufferMs: secondsToMilliseconds(buffer?.rebufferSeconds),
        targetBufferBytes: buffer?.maxBytes,
        decoderFallback: androidOptions?.decoderFallback,
        dolbyVisionMode: androidOptions?.dolbyVision,
        tunneling: androidOptions?.tunneling,
    };
}
function nativePlatform() {
    if (/Android/i.test(navigator.userAgent))
        return 'android';
    if (/Windows/i.test(navigator.userAgent))
        return 'windows';
    if (/Macintosh|Mac OS X/i.test(navigator.userAgent))
        return 'macos';
    return 'linux';
}
function nativeBackend(options) {
    return options.nativeBackend;
}
function secondsToMilliseconds(value) {
    return value === undefined ? undefined : Math.max(0, Math.round(value * 1000));
}
function normalizeError(error) {
    if (typeof error === 'object' && error && 'code' in error && 'message' in error) {
        return error;
    }
    return { code: 'transport', message: errorMessage(error) };
}
function errorMessage(error) {
    if (error instanceof Error)
        return error.message;
    if (typeof error === 'string')
        return error;
    if (typeof error === 'object' && error) {
        for (const key of ['message', 'error', 'detail', 'cause']) {
            if (key in error) {
                const value = error[key];
                if (value !== error) {
                    const message = errorMessage(value);
                    if (message && message !== '[object Object]')
                        return message;
                }
            }
        }
        try {
            return JSON.stringify(error);
        }
        catch { /* fall through */ }
    }
    return String(error);
}

function tauriVideoBackend(defaults = {}) {
    return {
        id: 'tauri',
        isAvailable: ({ userAgent, global }) => hasTauriRuntime(global)
            && /Android|Linux|Windows|Macintosh/i.test(userAgent),
        open: ({ element, options }) => attachTauriBackend(element, options, defaults),
    };
}
/** Create the common Air client with the native Tauri backend installed. */
function createTauriVideoClient(options = {}) {
    const { playback, adapters, ...clientOptions } = options;
    return createVideoClient({
        ...clientOptions,
        adapters: [tauriVideoBackend(playback), ...(adapters ?? [])],
    });
}
const defaultTauriVideoClient = createTauriVideoClient();
/** Same Promise API as @get-air/video, with the Tauri adapter installed. */
function attachVideo(element, options) {
    return defaultTauriVideoClient.attach(element, options);
}
function attachTauriVideo(element, options) {
    return defaultTauriVideoClient.attach(element, { ...options, backend: 'tauri' });
}
/** Raw adapter factory for advanced registry/Effect integrations. */
function attachTauriBackend(element, options, defaults = {}) {
    const playback = mergePlayback(defaults, options.backendOptions?.tauri);
    const legacy = {
        ...options,
        backend: 'tauri',
        nativeBackend: playback.engine,
        platform: {
            android: playback.android,
            androidTv: playback.androidTv,
            linux: playback.linux,
            windows: playback.windows,
            macos: playback.macos,
        },
    };
    return attachTauriBackend$1(element, legacy);
}
function mergePlayback(defaults, requested) {
    return {
        ...defaults,
        ...requested,
        android: mergePlatformOptions(defaults.android, requested?.android),
        androidTv: mergePlatformOptions(defaults.androidTv, requested?.androidTv),
        linux: mergePlatformOptions(defaults.linux, requested?.linux),
        windows: mergePlatformOptions(defaults.windows, requested?.windows),
        macos: mergePlatformOptions(defaults.macos, requested?.macos),
    };
}
function mergePlatformOptions(defaults, requested) {
    if (!defaults && !requested)
        return undefined;
    return {
        ...defaults,
        ...requested,
        buffer: defaults?.buffer || requested?.buffer
            ? { ...defaults?.buffer, ...requested?.buffer }
            : undefined,
    };
}
function hasTauriRuntime(global) {
    return '__TAURI_INTERNALS__' in global || '__TAURI__' in global;
}

export { TAURI_VIDEO_PACKAGE_NAME, TAURI_VIDEO_PACKAGE_VERSION, TAURI_VIDEO_PROTOCOL_VERSION, attachTauriBackend, attachTauriVideo, attachVideo, createTauriVideoClient, getTauriVideoDiagnostics, registerVideoControls, tauriVideoBackend, verifyTauriVideoProtocol };
//# sourceMappingURL=index.js.map
