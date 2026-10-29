# pi-animations

Animated thinking/working/tool indicators for pi coding agent.

## Structure

- `animations.ts` — single-file extension: 26 animations + `/animation` command + AssistantMessageComponent patch
- `explorations/` — standalone demos (`bun run explorations/XX-name.ts`)
- `tmux-demo.sh` — launch all demos in tmux

## Quick start

```bash
pi -e ./animations.ts
/animation showcase    # browse all
/animation fire3       # set all states
```

## Architecture

- **1-line**: `setWorkingMessage()` (rendered in the editor top border since pi 0.85) + `setWorkingIndicator({ frames: [] })` to hide pi's spinner
- **Multi-line** hides pi's status with `setWorkingVisible(false)`; always restore in `stopWorkingAnimation()`
- **Imports**: `@earendil-works/pi-coding-agent` / `@earendil-works/pi-tui` (the `@mariozechner/*` scope is legacy)
- **Multi-line**: `setWidget("anim-multi", lines)` for widgets above the editor
- **Thinking label**: monkey-patch `AssistantMessageComponent.updateContent()`
- **State priority**: thinking > tool > working
- **Config**: `~/.pi/agent/extensions/pi-tui-animations.json`
- **AnimationFn**: `(frame, width, phase?) => string | string[]`
