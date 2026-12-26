import { Schema } from 'effect';
declare const VideoNativeProtocolMismatchError_base: Schema.TaggedErrorClass<VideoNativeProtocolMismatchError, "VideoNativeProtocolMismatchError", {
    readonly _tag: Schema.tag<"VideoNativeProtocolMismatchError">;
} & {
    expectedProtocolVersion: typeof Schema.Int;
    actualProtocolVersion: Schema.optional<typeof Schema.Int>;
    packageName: typeof Schema.String;
    packageVersion: typeof Schema.String;
    crateName: Schema.optional<typeof Schema.String>;
    crateVersion: Schema.optional<typeof Schema.String>;
    message: typeof Schema.String;
    cause: Schema.optional<typeof Schema.String>;
}>;
/**
 * The installed npm adapter and Rust plugin do not speak the same native IPC
 * protocol. Updating them to a compatible pair is the only recovery.
 */
export declare class VideoNativeProtocolMismatchError extends VideoNativeProtocolMismatchError_base {
}
export {};
