export type {
    ICallRequest,
    ICallResult,
    IAiVisionDescriptor,
    IAiVisible,
    IAiMember,
    IAiChild,
    PathSegment,
    SeenKinds,
} from "ai-vision" with { "resolution-mode": "import" };

type AiVisionModule = typeof import("ai-vision", { with: { "resolution-mode": "import" } });

let loaded: Promise<AiVisionModule> | undefined;

export function loadAiVision(): Promise<AiVisionModule> {
    loaded ??= import("ai-vision");
    return loaded;
}
