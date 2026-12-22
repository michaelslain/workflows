export type Frame = { text: string; failed: boolean }

declare module 'claude-code' {
    interface PluginState {
        'roadmap-dashboard': { frame: Shaped<Frame> }
    }
}
