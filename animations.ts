/**
 * pi-animations — Animated thinking/working/tool indicators for pi
 *
 * Usage:
 *   pi -e ./animations.ts
 *
 * Commands:
 *   /animation                  Show status + list
 *   /animation showcase         Interactive browser
 *   /animation <name>           Set all states
 *   /animation working:<name>   Set working only
 *   /animation thinking:<name>  Set thinking only
 *   /animation tool:<name>      Set tool only
 *   /animation width full|default|<n>
 *   /animation on|off|random
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { AssistantMessageComponent, getAgentDir } from "@earendil-works/pi-coding-agent";
import { Text, matchesKey } from "@earendil-works/pi-tui";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const rgb = (r: number, g: number, b: number) => `\x1b[38;2;${r};${g};${b}m`;
const bold = "\x1b[1m";
const dim = "\x1b[2m";
const reset = "\x1b[0m";
const nobold = "\x1b[22m";

// Pi gradient (nicobailon style): magenta → purple → cyan
const PI_GRAD = [
	[255, 0, 135], [175, 95, 175], [135, 95, 215],
	[95, 95, 255], [95, 175, 255], [0, 255, 255],
];

function hsl(h: number, s = 1, l = 0.5): string {
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	let r = 0, g = 0, b = 0;
	if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
	else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
	else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
	return rgb(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255));
}

function lerpGrad(grad: number[][], t: number): [number, number, number] {
	const i = Math.floor(t * (grad.length - 1));
	const i2 = Math.min(i + 1, grad.length - 1);
	const lt = (t * (grad.length - 1)) % 1;
	return [
		Math.round(grad[i][0] + (grad[i2][0] - grad[i][0]) * lt),
		Math.round(grad[i][1] + (grad[i2][1] - grad[i][1]) * lt),
		Math.round(grad[i][2] + (grad[i2][2] - grad[i][2]) * lt),
	];
}

const ellipsis = (f: number) => [".", "..", "...", ""][Math.floor(f / 10) % 4];

type AnimPhase = "thinking" | "working" | "tool";
type AnimationFn = (frame: number, width: number, phase?: AnimPhase) => string | string[];

const PHASE_LABELS: Record<AnimPhase, string> = {
	thinking: "Thinking",
	working: "Working",
	tool: "Running",
};

// Unicode block-loader helpers (inspired by monospace CSS loaders)
const BLOCK_RED: [number, number, number] = [228, 60, 83];
type BlockCell = { x: number; y: number; ch: string };

function blockCell(ch: string): string {
	if (ch === "█") return bold + rgb(255, 76, 100) + ch + nobold;
	if (ch === "▓") return rgb(BLOCK_RED[0], BLOCK_RED[1], BLOCK_RED[2]) + ch;
	if (ch === "▒") return rgb(190, 55, 78) + ch;
	return rgb(145, 50, 68) + ch;
}

function trackCell(): string {
	return rgb(78, 48, 58) + "░";
}

function wrapIndex(i: number, len: number): number {
	return ((i % len) + len) % len;
}

function renderBlockTrack(width: number, blocks: { pos: number; ch: string }[]): string {
	const cells = Array.from({ length: width }, () => trackCell());
	for (const b of blocks) {
		const pos = Math.round(b.pos);
		if (pos >= 0 && pos < width) cells[pos] = blockCell(b.ch);
	}
	return cells.join("") + reset;
}

function renderBlockGrid(width: number, height: number, isTrack: (x: number, y: number) => boolean, blocks: BlockCell[]): string[] {
	const grid = Array.from({ length: height }, (_, y) =>
		Array.from({ length: width }, (_, x) => isTrack(x, y) ? trackCell() : " ")
	);
	for (const b of blocks) {
		if (b.x >= 0 && b.x < width && b.y >= 0 && b.y < height) grid[b.y][b.x] = blockCell(b.ch);
	}
	return grid.map(row => row.join("") + reset);
}

function pathCell(path: { x: number; y: number }[], idx: number, ch: string): BlockCell {
	const p = path[wrapIndex(idx, path.length)];
	return { x: p.x, y: p.y, ch };
}

// ─── 02 Neural Pulse ─────────────────────────────────────────────
const neuralPulse: AnimationFn = (f, w) => {
	const N = Math.min(14, Math.floor(w / 4));
	const d = rgb(60, 60, 80);
	const pulse = [rgb(80, 80, 120), rgb(120, 100, 200), rgb(180, 140, 255), rgb(220, 180, 255), rgb(255, 220, 255), rgb(220, 180, 255), rgb(180, 140, 255)];
	let line = "";
	for (let i = 0; i < N; i++) {
		const dist = ((i - (f * 0.5)) % N + N) % N;
		const pi = dist < pulse.length ? Math.floor(dist) : -1;
		line += (pi >= 0 ? pulse[pi] : d) + (pi >= 0 ? "●" : "○");
		if (i < N - 1) { const cd = ((i + 0.5 - (f * 0.5)) % N + N) % N; line += (cd < pulse.length ? pulse[Math.min(Math.floor(cd), pulse.length - 1)] : d) + "──"; }
	}
	return line + reset;
};

// ─── 03 Glitch Text ──────────────────────────────────────────────
const glitchText: AnimationFn = (f, _w, phase) => {
	const text = PHASE_LABELS[phase || "thinking"];
	const glyphs = "█▓▒░╳╱╲¥£€$#@!?&%~*";
	const colors = [rgb(0, 255, 200), rgb(255, 0, 100), rgb(100, 200, 255), rgb(255, 255, 0)];
	let line = "";
	for (let i = 0; i < text.length; i++) {
		if (Math.random() < 0.12) line += colors[Math.floor(Math.random() * colors.length)] + glyphs[Math.floor(Math.random() * glyphs.length)];
		else if (Math.random() < 0.06) line += rgb(0, 255, 200) + (text[Math.min(Math.max(i + (Math.random() < 0.5 ? -1 : 1), 0), text.length - 1)] || " ");
		else line += bold + rgb(255, 255, 255) + text[i] + nobold;
	}
	const jitter = Math.random() < 0.1 ? " ".repeat(Math.floor(Math.random() * 3)) : "";
	return jitter + line + reset;
};

// ─── 05 Plasma Wave (1-line) ─────────────────────────────────────
const plasmaWave: AnimationFn = (f, w) => {
	const chars = " ·∘○◎●◉█";
	const W = w;
	let line = "";
	for (let x = 0; x < W; x++) {
		const v = (Math.sin(x * 0.15 + f * 0.08) + Math.sin(x * 0.1 + f * 0.06) + Math.sin(Math.sqrt(x * x) * 0.15 + f * 0.1)) / 3;
		const n = (v + 1) / 2;
		const r = Math.round(Math.sin(n * Math.PI * 2) * 127 + 128);
		const g = Math.round(Math.sin(n * Math.PI * 2 + 2.094) * 127 + 128);
		const b = Math.round(Math.sin(n * Math.PI * 2 + 4.189) * 127 + 128);
		line += rgb(r, g, b) + chars[Math.floor(n * (chars.length - 1))];
	}
	return line + reset;
};

// ─── 06 Pac-Man Chase ────────────────────────────────────────────
const pacmanChase: AnimationFn = (f, w) => {
	const W = Math.min(40, w);
	const pac = [rgb(255, 255, 0) + "ᗧ", rgb(255, 255, 0) + "●"];
	const ghost = rgb(255, 80, 80) + "ᗣ";
	const dot = rgb(255, 180, 100) + "·";
	const power = bold + rgb(255, 255, 255) + "●" + nobold;
	const pp = f % (W + 8), gp = (f - 4 + W + 8) % (W + 8);
	let line = "";
	for (let i = 0; i < W; i++) {
		if (i === pp % W && pp < W) line += pac[f % 4 < 2 ? 0 : 1];
		else if (i === gp % W && gp < W) line += ghost;
		else if (i > pp || pp >= W) line += (i % 8 === 0) ? power : dot;
		else line += " ";
	}
	return line + reset;
};

// ─── 07 Matrix Rain (1-line) ─────────────────────────────────────
let matrixDrops: { x: number; phase: number; speed: number }[] = [];
let matrixLastW = 0;
const matrixChars = "ﾊﾐﾋｰｳｼﾅﾓﾆｻﾜﾂｵﾘ012789Z";
const matrixRain: AnimationFn = (f, w) => {
	const W = w;
	if (W !== matrixLastW) {
		const count = Math.max(15, Math.floor(W * 0.4));
		matrixDrops = Array.from({ length: count }, () => ({ x: Math.floor(Math.random() * W), phase: Math.random() * 100, speed: 0.3 + Math.random() * 0.5 }));
		matrixLastW = W;
	}
	const buf = new Array(W).fill(" ");
	for (const d of matrixDrops) {
		const pos = Math.floor((f * d.speed + d.phase) % (W + 5));
		if (pos < W) buf[pos] = rgb(0, 255, 0) + bold + matrixChars[Math.floor(Math.random() * matrixChars.length)] + nobold;
		if (pos - 1 >= 0 && pos - 1 < W && buf[pos - 1] === " ") buf[pos - 1] = rgb(0, 160, 0) + matrixChars[Math.floor(Math.random() * matrixChars.length)];
		if (pos - 2 >= 0 && pos - 2 < W && buf[pos - 2] === " ") buf[pos - 2] = rgb(0, 80, 0) + matrixChars[Math.floor(Math.random() * matrixChars.length)];
	}
	return buf.join("") + reset;
};

// ─── 08 Pipeline ─────────────────────────────────────────────────
const pipeline: AnimationFn = (f) => {
	const icons = [
		{ i: "\uf0e7", c: rgb(255, 200, 50) }, { i: "\uf013", c: rgb(100, 180, 255) },
		{ i: "\uf121", c: rgb(150, 255, 150) }, { i: "\uf0ad", c: rgb(255, 150, 100) }, { i: "\uf00c", c: rgb(100, 255, 200) }
	];
	const pw = 5, total = icons.length * (pw + 1) + 1, pp = (f * 0.4) % total;
	let line = "";
	for (let i = 0; i < icons.length; i++) {
		const ss = i * (pw + 1), active = pp >= ss && pp < ss + pw + 1;
		line += (active ? bold : dim) + icons[i].c + icons[i].i + " " + reset;
		if (i < icons.length - 1) for (let p = 0; p < pw; p++) { const pos = ss + 1 + p; line += (Math.abs(pp - pos) < 1.5 ? bold + rgb(255, 255, 255) + "═" : pp > pos ? icons[i].c + "─" : rgb(60, 60, 80) + "─"); }
	}
	return line + reset;
};

// ─── 10 Starfield ────────────────────────────────────────────────
const starChars = ["·", "∙", "•", "✦", "★"];
type Star = { x: number; speed: number; bright: number; ch: string };
let stars: Star[] = [];
let starsLastW = 0;
function ensureStars(W: number) {
	if (W !== starsLastW) {
		const count = Math.max(20, Math.floor(W * 0.6));
		stars = Array.from({ length: count }, () => {
			const speed = 0.2 + Math.random() * 1.2;
			const layer = Math.floor(speed / 0.3);
			return { x: Math.random() * W, speed, bright: Math.min(255, 80 + layer * 40), ch: starChars[Math.min(layer, starChars.length - 1)] };
		});
		starsLastW = W;
	}
}
const starfield: AnimationFn = (f, w) => {
	const W = w;
	ensureStars(W);
	const buf = new Array(W).fill(" ");
	for (const s of stars) {
		const xi = Math.floor(s.x);
		if (xi >= 0 && xi < W) buf[xi] = rgb(s.bright, s.bright, Math.min(255, s.bright + 40)) + s.ch;
		s.x += s.speed;
		if (s.x >= W) { s.x = 0; s.speed = 0.2 + Math.random() * 1.2; const l = Math.floor(s.speed / 0.3); s.bright = Math.min(255, 80 + l * 40); s.ch = starChars[Math.min(l, starChars.length - 1)]; }
	}
	return buf.join("") + reset;
};

// ─── 12 Fire ─────────────────────────────────────────────────────
const fireChars = " .:-=+*#%@█";
const firePalette = [[0, 0, 0], [50, 0, 0], [120, 30, 0], [200, 80, 0], [240, 160, 30], [255, 230, 120], [255, 255, 200]];
let fireBuf: Float64Array[] = [];
let fireLastW = 0;
const fire: AnimationFn = (f, w) => {
	const W = w;
	if (W !== fireLastW) { fireBuf = Array.from({ length: 4 }, () => new Float64Array(W)); fireLastW = W; }
	for (let x = 0; x < W; x++) fireBuf[3][x] = Math.random() > 0.35 ? 1 : Math.random() * 0.5;
	for (let y = 0; y < 3; y++) for (let x = 0; x < W; x++)
		fireBuf[y][x] = (fireBuf[y + 1][(x - 1 + W) % W] + fireBuf[y + 1][x] + fireBuf[y + 1][(x + 1) % W]) / 3.1;
	let line = "";
	for (let x = 0; x < W; x++) {
		const v = Math.min(1, Math.max(0, fireBuf[0][x]));
		const pi = Math.floor(v * (firePalette.length - 1));
		const ci = Math.floor(v * (fireChars.length - 1));
		const [r, g, b] = firePalette[pi];
		line += rgb(r, g, b) + fireChars[ci];
	}
	return line + reset;
};

// ─── 15 Icon Morphing ────────────────────────────────────────────
const morphIcons = [
	{ ch: "\uf0eb", r: 255, g: 220, b: 50 }, { ch: "\uf013", r: 100, g: 180, b: 255 },
	{ ch: "\uf0e7", r: 255, g: 150, b: 50 }, { ch: "\uf135", r: 255, g: 100, b: 100 },
	{ ch: "\uf005", r: 255, g: 255, b: 100 }, { ch: "\uf06d", r: 255, g: 120, b: 30 },
	{ ch: "\uf0ac", r: 100, g: 200, b: 255 }, { ch: "\uf004", r: 255, g: 80, b: 120 }
];
const trans = "░▒▓█▓▒░";
const iconMorphing: AnimationFn = (f) => {
	const cd = 25, pos = f % (morphIcons.length * cd);
	const ci = Math.floor(pos / cd), ni = (ci + 1) % morphIcons.length, p = (pos % cd) / cd;
	const cur = morphIcons[ci], nxt = morphIcons[ni];
	const r = Math.round(cur.r + (nxt.r - cur.r) * p), g = Math.round(cur.g + (nxt.g - cur.g) * p), b = Math.round(cur.b + (nxt.b - cur.b) * p);
	let display = p < 0.3 ? cur.ch : p < 0.7 ? trans[Math.min(Math.floor((p - 0.3) / 0.4 * trans.length), trans.length - 1)] : nxt.ch;
	let trail = "";
	for (let i = 0; i < 20; i++) { const sp = Math.random() < 0.25 ? (Math.random() < 0.5 ? "✦" : "·") : " "; const br = Math.floor(Math.random() * 155 + 100); trail += rgb(br, br, Math.floor(br * 0.8)) + sp; }
	return rgb(r, g, b) + display + "  " + trail + reset;
};

// ─── 16 Brainstorm ───────────────────────────────────────────────
const weatherPhases = [
	{ icon: "\ue30d", label: "calm", r: 255, g: 200, b: 50 },
	{ icon: "\ue302", label: "thinking.", r: 180, g: 180, b: 200 },
	{ icon: "\ue318", label: "thinking..", r: 140, g: 140, b: 180 },
	{ icon: "\ue31d", label: "EUREKA!", r: 255, g: 255, b: 100 },
	{ icon: "\ue30b", label: "insight!", r: 255, g: 220, b: 100 },
	{ icon: "\ue302", label: "processing", r: 160, g: 160, b: 190 }
];
const brainstorm: AnimationFn = (f) => {
	const pd = 35, pos = f % (weatherPhases.length * pd), pi = Math.floor(pos / pd), p = weatherPhases[pi];
	const glow = Math.sin(f * 0.15) * 30;
	const r = Math.min(255, Math.max(0, p.r + glow)), g = Math.min(255, Math.max(0, p.g + glow)), b = Math.min(255, Math.max(0, p.b + glow));
	let sparks = "";
	for (let i = 0; i < 15; i++) { if (Math.random() < 0.15) { const br = Math.floor(Math.random() * 100 + 155); sparks += rgb(br, br, Math.min(255, br + 50)) + (Math.random() < 0.3 ? "⚡" : "✦"); } else sparks += " "; }
	return rgb(r, g, b) + bold + p.icon + "  " + p.label + nobold + " " + sparks + reset;
};

// ─── 19 Dev Constellation ────────────────────────────────────────
const devNodes = [
	{ ch: "\ue796", c: [50, 150, 255] }, { ch: "\ue718", c: [80, 200, 120] }, { ch: "\ue73c", c: [255, 200, 50] },
	{ ch: "\ue7a8", c: [200, 100, 255] }, { ch: "\uf13b", c: [100, 200, 255] }, { ch: "\ue61e", c: [255, 100, 100] }
];
const devConstellation: AnimationFn = (f) => {
	const gap = 5, totalW = devNodes.length * (gap + 1) - 1, pp = (f * 0.4) % totalW;
	let line = "";
	for (let i = 0; i < devNodes.length; i++) {
		const np = i * (gap + 1), dist = Math.abs(pp - np);
		line += (dist < 1.5 ? bold : dim) + rgb(devNodes[i].c[0], devNodes[i].c[1], devNodes[i].c[2]) + devNodes[i].ch + nobold;
		if (i < devNodes.length - 1) for (let g = 0; g < gap; g++) { const cp = np + 1 + g, cd = Math.abs(pp - cp); line += (cd < 1 ? bold + rgb(255, 255, 255) + "━" : cd < 2.5 ? rgb(150, 150, 200) + "─" : rgb(40, 40, 55) + "·"); }
	}
	return line + reset;
};

// ─── 20 Crush Scramble ───────────────────────────────────────────
const scrambleChars = "0123456789abcdefABCDEF~!@#$£€%^&*()+=_";
const scrambleBirths = Array.from({ length: 15 }, () => Math.random() * 20);
const scrambleRamp: number[][] = [];
for (let i = 0; i < 24; i++) { const t = i / 24, a = t * Math.PI * 2; scrambleRamp.push([Math.round(Math.sin(a) * 127 + 128), Math.round(Math.sin(a + 2.094) * 80 + 80), Math.round(Math.sin(a + 4.189) * 127 + 128)]); }
const crushScramble: AnimationFn = (f, _w, phase) => {
	const sw = 15, init = f > 20;
	let line = "";
	for (let i = 0; i < sw; i++) {
		const ci = (i + (init ? f : 0)) % scrambleRamp.length, [r, g, b] = scrambleRamp[ci];
		line += rgb(r, g, b) + (!init && f < scrambleBirths[i] ? "." : scrambleChars[Math.floor(Math.random() * scrambleChars.length)]);
	}
	const label = PHASE_LABELS[phase || "thinking"];
	line += " " + rgb(200, 200, 200) + label;
	if (init) line += rgb(200, 200, 200) + ellipsis(f);
	return line + reset;
};

// ─── 21 Pi Logo Pulse ────────────────────────────────────────────
const piLogoPulse: AnimationFn = (f) => {
	const piGlyph = "\ue22c", label = "";
	const breath = (Math.sin(f * 0.08) + 1) / 2;
	const gi = Math.floor((f * 0.3) % PI_GRAD.length);
	const gi2 = (gi + 1) % PI_GRAD.length;
	const t = (f * 0.3) % 1;
	const r = Math.round(PI_GRAD[gi][0] + (PI_GRAD[gi2][0] - PI_GRAD[gi][0]) * t);
	const g = Math.round(PI_GRAD[gi][1] + (PI_GRAD[gi2][1] - PI_GRAD[gi][1]) * t);
	const b = Math.round(PI_GRAD[gi][2] + (PI_GRAD[gi2][2] - PI_GRAD[gi][2]) * t);
	const br = 0.6 + breath * 0.4;
	const trailChars = "·∘○◎●";
	let trail = "";
	for (let i = 0; i < 20; i++) {
		const phase = (i / 20 * Math.PI * 2 + f * 0.1), ti = Math.floor((Math.sin(phase) + 1) / 2 * (trailChars.length - 1));
		const fade = Math.max(30, 200 - i * 8);
		trail += rgb(Math.floor(r * fade / 255), Math.floor(g * fade / 255), Math.floor(b * fade / 255)) + trailChars[ti];
	}
	return bold + rgb(Math.round(r * br), Math.round(g * br), Math.round(b * br)) + piGlyph + label + nobold + "  " + trail + reset;
};

// ─── 22 Shimmer Text ─────────────────────────────────────────────
const shimmerText: AnimationFn = (f, _w, phase) => {
	const text = PHASE_LABELS[phase || "thinking"] + "...";
	const base = [200, 200, 200];
	let line = "";
	for (let i = 0; i < text.length; i++) {
		const wave = Math.sin((i - f * 0.3) * 0.8);
		if (wave > 0.3) {
			const intensity = (wave - 0.3) / 0.7;
			const gi = Math.floor(((i + f * 0.5) % (PI_GRAD.length * 2)));
			const gIdx = gi < PI_GRAD.length ? gi : PI_GRAD.length * 2 - 1 - gi;
			const gc = PI_GRAD[Math.min(gIdx, PI_GRAD.length - 1)];
			line += bold + rgb(Math.round(base[0] + (gc[0] - base[0]) * intensity), Math.round(base[1] + (gc[1] - base[1]) * intensity), Math.round(base[2] + (gc[2] - base[2]) * intensity)) + text[i] + nobold;
		} else {
			line += rgb(base[0], base[1], base[2]) + text[i];
		}
	}
	return line + reset;
};

// ─── 24 Vibe Typewriter ──────────────────────────────────────────
const vibeMessages = [
	"Engaging warp drive...", "Running diagnostics...", "Recalibrating sensors...",
	"Scanning the horizon...", "Channeling the cosmos...", "Weaving neural threads...", "Parsing the matrix...",
];
const cursorChars = ["✦", "✧", "⚡", "★", "·"];
const cursorColors = [[255, 220, 100], [100, 200, 255], [255, 100, 200], [200, 255, 100]];
let vibeIdx = 0, vibeCharIdx = 0, vibeHold = 0;
const vibeTypewriter: AnimationFn = (f) => {
	const vibe = vibeMessages[vibeIdx];
	if (vibeHold > 0) { vibeHold--; if (vibeHold === 0) { vibeIdx = (vibeIdx + 1) % vibeMessages.length; vibeCharIdx = 0; } }
	else if (vibeCharIdx < vibe.length) vibeCharIdx++;
	else vibeHold = 30;
	const shown = vibe.slice(0, vibeCharIdx);
	const cc = cursorColors[f % cursorColors.length];
	const cursor = vibeCharIdx < vibe.length ? rgb(cc[0], cc[1], cc[2]) + bold + cursorChars[f % cursorChars.length] + nobold : "";
	return rgb(200, 200, 220) + shown + cursor + reset;
};

// ─── 26 Orbit Dots ───────────────────────────────────────────────
const dotChars = ["·", "∘", "○", "●", "◉", "●", "○", "∘"];
const orbitDots: AnimationFn = (f, _w, phase) => {
	let line = "";
	for (let i = 0; i < 5; i++) {
		const phase = Math.sin(f * 0.12 - i * 0.8), norm = (phase + 1) / 2;
		const ci = Math.floor(norm * (dotChars.length - 1));
		const [r, g, b] = lerpGrad(PI_GRAD, ((i + f * 0.1) % PI_GRAD.length) / PI_GRAD.length);
		const br = 0.4 + norm * 0.6;
		line += (norm > 0.7 ? bold : "") + rgb(Math.round(r * br), Math.round(g * br), Math.round(b * br)) + dotChars[ci] + nobold + " ";
	}
	const [lr, lg, lb] = lerpGrad(PI_GRAD, (f * 0.08 % PI_GRAD.length) / PI_GRAD.length);
	const label = PHASE_LABELS[phase || "thinking"];
	line += "  " + rgb(lr, lg, lb) + label + rgb(180, 180, 200) + ellipsis(f);
	return line + reset;
};

// ─── 27 Neon Bounce ──────────────────────────────────────────────
const bounceTrail: { pos: number; age: number; color: number[] }[] = [];
const trailGlyphs = ["█", "▓", "▒", "░", "·"];
const neonBounce: AnimationFn = (f, w) => {
	const W = w;
	const cycle = (f * 0.6) % (W * 2), pos = Math.floor(cycle < W ? cycle : W * 2 - cycle);
	const [r, g, b] = lerpGrad(PI_GRAD, pos / W);
	bounceTrail.push({ pos, age: 0, color: [r, g, b] });
	const buf = new Array(W).fill(" ");
	for (const t of bounceTrail) {
		if (t.age < trailGlyphs.length && t.pos < W) {
			const fade = Math.max(0, 1 - t.age / 5);
			buf[t.pos] = rgb(Math.round(t.color[0] * fade), Math.round(t.color[1] * fade), Math.round(t.color[2] * fade)) + trailGlyphs[Math.min(t.age, trailGlyphs.length - 1)];
		}
		t.age++;
	}
	if (pos < W) buf[pos] = bold + rgb(Math.min(255, r + 50), Math.min(255, g + 50), Math.min(255, b + 50)) + "█" + nobold;
	while (bounceTrail.length > 0 && bounceTrail[0].age > 5) bounceTrail.shift();
	return rgb(80, 80, 100) + "▐" + buf.join("") + rgb(80, 80, 100) + "▌" + reset;
};

// ─── Unicode Block Loaders ───────────────────────────────────────
const blockWave: AnimationFn = (f, w) => {
	const W = Math.max(10, Math.min(28, w));
	const half = (W - 1) / 2;
	const cycle = half * 2;
	const t = ((f * 0.22) % cycle + cycle) % cycle;
	const p = t <= half ? t : cycle - t;
	const p2 = W - 1 - p;
	let line = "";
	for (let x = 0; x < W; x++) {
		const dist = Math.min(Math.abs(x - p), Math.abs(x - p2));
		if (dist < 0.6) line += blockCell("█");
		else if (dist < 1.3) line += blockCell("▓");
		else if (dist < 2.2) line += blockCell("▒");
		else line += trackCell();
	}
	return line + reset;
};

const conveyorLoop: AnimationFn = (f, w) => {
	const W = Math.max(10, Math.min(32, w));
	const head = Math.floor((f * 0.45) % (W + 4)) - 2;
	return renderBlockTrack(W, [
		{ pos: head - 2, ch: "▒" },
		{ pos: head - 1, ch: "▓" },
		{ pos: head, ch: "█" },
	]);
};

function accordionBlockPosition(frame: number, width: number): number {
	const period = 90;
	const t = ((frame % period) + period) % period / period;
	return ((1 - Math.cos(t * Math.PI * 2)) / 2) * (width - 1);
}

const accordionLoader: AnimationFn = (f, w) => {
	const W = Math.max(10, Math.min(32, w));
	return renderBlockTrack(W, [
		{ pos: accordionBlockPosition(f - 8, W), ch: "▒" },
		{ pos: accordionBlockPosition(f - 4, W), ch: "▓" },
		{ pos: accordionBlockPosition(f, W), ch: "█" },
	]);
};

const SQUARE_SNAKE_PATH: { x: number; y: number }[] = [
	{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 },
	{ x: 4, y: 1 }, { x: 4, y: 2 }, { x: 4, y: 3 }, { x: 4, y: 4 },
	{ x: 3, y: 4 }, { x: 2, y: 4 }, { x: 1, y: 4 }, { x: 0, y: 4 },
	{ x: 0, y: 3 }, { x: 0, y: 2 }, { x: 0, y: 1 },
];

const squareSnake: AnimationFn = (f) => {
	const step = Math.floor(f * 0.35);
	return renderBlockGrid(5, 5, () => false, [
		pathCell(SQUARE_SNAKE_PATH, step - 3, "░"),
		pathCell(SQUARE_SNAKE_PATH, step - 2, "▒"),
		pathCell(SQUARE_SNAKE_PATH, step - 1, "▓"),
		pathCell(SQUARE_SNAKE_PATH, step, "█"),
	]);
};

const INFINITY_TRACK_PATH: { x: number; y: number }[] = [
	{ x: 4, y: 0 }, { x: 3, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 },
	{ x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }, { x: 0, y: 4 },
	{ x: 1, y: 4 }, { x: 2, y: 4 }, { x: 3, y: 4 }, { x: 4, y: 4 },
	{ x: 4, y: 3 }, { x: 4, y: 2 }, { x: 4, y: 1 }, { x: 4, y: 0 },
	{ x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 },
	{ x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 },
	{ x: 7, y: 4 }, { x: 6, y: 4 }, { x: 5, y: 4 }, { x: 4, y: 4 },
	{ x: 4, y: 3 }, { x: 4, y: 2 }, { x: 4, y: 1 },
];

const infinityTrack: AnimationFn = (f) => {
	const step = Math.floor(f * 0.35);
	return renderBlockGrid(9, 5, (x, y) => y === 0 || y === 4 || x === 0 || x === 4 || x === 8, [
		pathCell(INFINITY_TRACK_PATH, step - 2, "▒"),
		pathCell(INFINITY_TRACK_PATH, step - 1, "▓"),
		pathCell(INFINITY_TRACK_PATH, step, "█"),
	]);
};

// ─── 3-LINE: Fire ────────────────────────────────────────────────
let fire3Buf: Float64Array[] = [];
let fire3LastW = 0;
const fire3: AnimationFn = (f, w) => {
	const W = w;
	if (W !== fire3LastW) { fire3Buf = Array.from({ length: 5 }, () => new Float64Array(W)); fire3LastW = W; }
	for (let x = 0; x < W; x++) fire3Buf[4][x] = Math.random() > 0.3 ? 1 : Math.random() * 0.5;
	for (let y = 0; y < 4; y++) for (let x = 0; x < W; x++)
		fire3Buf[y][x] = (fire3Buf[y + 1][(x - 1 + W) % W] + fire3Buf[y + 1][x] + fire3Buf[y + 1][(x + 1) % W]) / 3.08;
	const lines: string[] = [];
	for (let row = 0; row < 3; row++) {
		let line = "";
		for (let x = 0; x < W; x++) {
			const v = Math.min(1, Math.max(0, fire3Buf[row][x]));
			const ci = Math.floor(v * (fireChars.length - 1));
			const pi = Math.floor(v * (firePalette.length - 1));
			const [r, g, b] = firePalette[pi];
			line += rgb(r, g, b) + fireChars[ci];
		}
		lines.push(line + reset);
	}
	return lines;
};

// ─── 3-LINE: Matrix Rain ─────────────────────────────────────────
let mat3Drops: { x: number; y: number; speed: number; len: number }[] = [];
let mat3LastW = 0;
const matrix3: AnimationFn = (f, w) => {
	const W = w, H = 3;
	if (W !== mat3LastW) {
		const count = Math.max(20, Math.floor(W * 0.5));
		mat3Drops = Array.from({ length: count }, () => ({ x: Math.floor(Math.random() * W), y: Math.random() * -5, speed: 0.15 + Math.random() * 0.35, len: 2 + Math.floor(Math.random() * 3) }));
		mat3LastW = W;
	}
	const grid: string[][] = Array.from({ length: H }, () => new Array(W).fill(rgb(10, 30, 10) + " "));
	for (const d of mat3Drops) {
		d.y += d.speed;
		if (d.y > H + d.len) { d.y = -d.len; d.x = Math.floor(Math.random() * W); d.speed = 0.15 + Math.random() * 0.35; }
		for (let t = 0; t < d.len; t++) {
			const row = Math.floor(d.y - t);
			if (row >= 0 && row < H && d.x < W) {
				const ch = matrixChars[Math.floor(Math.random() * matrixChars.length)];
				const brightness = t === 0 ? 255 : Math.max(40, 200 - t * 60);
				grid[row][d.x] = (t === 0 ? bold : "") + rgb(0, brightness, 0) + ch + (t === 0 ? nobold : "");
			}
		}
	}
	return grid.map(row => row.join("") + reset);
};

// ─── 3-LINE: Starfield ───────────────────────────────────────────
let stars3: { x: number; y: number; speed: number; ch: string; bright: number }[] = [];
let stars3LastW = 0;
const starfield3: AnimationFn = (f, w) => {
	const W = w, H = 3;
	if (W !== stars3LastW) {
		const count = Math.max(30, Math.floor(W * 0.7));
		stars3 = Array.from({ length: count }, () => {
			const speed = 0.15 + Math.random() * 1.0;
			const layer = Math.floor(speed / 0.25);
			return { x: Math.random() * W, y: Math.floor(Math.random() * 3), speed, ch: starChars[Math.min(layer, starChars.length - 1)], bright: Math.min(255, 60 + layer * 40) };
		});
		stars3LastW = W;
	}
	const grid: string[][] = Array.from({ length: H }, () => new Array(W).fill(" "));
	for (const s of stars3) {
		const xi = Math.floor(s.x);
		if (xi >= 0 && xi < W && s.y < H) grid[s.y][xi] = rgb(s.bright, s.bright, Math.min(255, s.bright + 40)) + s.ch;
		s.x += s.speed;
		if (s.x >= W) { s.x = 0; s.y = Math.floor(Math.random() * 3); s.speed = 0.15 + Math.random() * 1.0; const l = Math.floor(s.speed / 0.25); s.bright = Math.min(255, 60 + l * 40); s.ch = starChars[Math.min(l, starChars.length - 1)]; }
	}
	return grid.map(row => row.join("") + reset);
};

// ─── 3-LINE: Aurora ──────────────────────────────────────────────
const aurora3: AnimationFn = (f, w) => {
	const W = w, H = 3;
	const auroraChars = " ░▒▓█▓▒░";
	const lines: string[] = [];
	for (let y = 0; y < H; y++) {
		let line = "";
		for (let x = 0; x < W; x++) {
			const v1 = Math.sin(x * 0.08 + f * 0.04 + y * 1.2);
			const v2 = Math.sin(x * 0.12 - f * 0.03 + y * 0.8);
			const v3 = Math.sin((x + y * 10) * 0.06 + f * 0.05);
			const n = (v1 + v2 + v3 + 3) / 6;
			const hue = (x * 3 + f * 2 + y * 40) % 360;
			const sat = 0.7 + n * 0.3;
			const lum = 0.15 + n * 0.45;
			const ci = Math.floor(n * (auroraChars.length - 1));
			line += hsl(hue, sat, lum) + auroraChars[ci];
		}
		lines.push(line + reset);
	}
	return lines;
};

// ─── Registry ────────────────────────────────────────────────────
type AnimCategory = "thinking" | "working" | "both";

interface AnimationDef {
	name: string;
	fn: AnimationFn;
	category: AnimCategory;
	description: string;
	lines: number;
}

const ANIMATIONS: AnimationDef[] = [
	// 1-line
	{ name: "neural-pulse", fn: neuralPulse, category: "thinking", description: "Energy pulses along neural pathway", lines: 1 },
	{ name: "glitch-text", fn: glitchText, category: "both", description: "Cyberpunk glitch effect", lines: 1 },
	{ name: "plasma-wave", fn: plasmaWave, category: "thinking", description: "Colorful plasma band", lines: 1 },
	{ name: "pacman", fn: pacmanChase, category: "working", description: "Pac-Man eating dots", lines: 1 },
	{ name: "matrix", fn: matrixRain, category: "both", description: "Matrix rain", lines: 1 },
	{ name: "pipeline", fn: pipeline, category: "working", description: "CI/CD pipeline with icons", lines: 1 },
	{ name: "starfield", fn: starfield, category: "thinking", description: "Horizontal parallax stars", lines: 1 },
	{ name: "fire", fn: fire, category: "working", description: "Demoscene fire", lines: 1 },
	{ name: "icon-morph", fn: iconMorphing, category: "both", description: "Morphing nerd font icons", lines: 1 },
	{ name: "brainstorm", fn: brainstorm, category: "thinking", description: "Weather icon storm", lines: 1 },
	{ name: "dev-constellation", fn: devConstellation, category: "thinking", description: "Dev icons with pulses", lines: 1 },
	{ name: "crush", fn: crushScramble, category: "both", description: "Crush-style scrambler", lines: 1 },
	{ name: "pi-pulse", fn: piLogoPulse, category: "both", description: "Pi logo with gradient pulse", lines: 1 },
	{ name: "shimmer", fn: shimmerText, category: "thinking", description: "Rainbow shimmer text", lines: 1 },
	{ name: "typewriter", fn: vibeTypewriter, category: "both", description: "Themed typewriter text", lines: 1 },
	{ name: "orbit-dots", fn: orbitDots, category: "thinking", description: "Pulsing orbit dots", lines: 1 },
	{ name: "neon-bounce", fn: neonBounce, category: "working", description: "Neon ball bouncing", lines: 1 },
	{ name: "block-wave", fn: blockWave, category: "thinking", description: "Symmetric unicode block wave", lines: 1 },
	{ name: "conveyor", fn: conveyorLoop, category: "working", description: "Unicode block conveyor loop", lines: 1 },
	{ name: "accordion", fn: accordionLoader, category: "working", description: "Eased unicode block accordion", lines: 1 },
	// multi-line
	{ name: "square-snake", fn: squareSnake, category: "both", description: "Unicode square snake", lines: 5 },
	{ name: "infinity-track", fn: infinityTrack, category: "thinking", description: "Unicode figure-8 track", lines: 5 },
	{ name: "fire3", fn: fire3, category: "working", description: "🔥 Demoscene fire (3-line)", lines: 3 },
	{ name: "matrix3", fn: matrix3, category: "both", description: "🟢 Matrix rain (3-line)", lines: 3 },
	{ name: "starfield3", fn: starfield3, category: "thinking", description: "✦ Deep starfield (3-line)", lines: 3 },
	{ name: "aurora", fn: aurora3, category: "thinking", description: "🌌 Aurora borealis (3-line)", lines: 3 },
];

function getAnimation(name: string): AnimationDef | undefined {
	return ANIMATIONS.find(a => a.name === name);
}

function getAnimationsForCategory(cat: AnimCategory): AnimationDef[] {
	return ANIMATIONS.filter(a => a.category === cat || a.category === "both");
}

// ═══════════════════════════════════════════════════════════════
// Extension entry point
// ═══════════════════════════════════════════════════════════════

const PATCH_KEY = Symbol.for("pi.ext.animatedThinking.patch");
const STATE_KEY = Symbol.for("pi.ext.animatedThinking.state");
const CONFIG_NAME = "pi-tui-animations.json";

// ─── Config persistence ─────────────────────────────────────────
interface AnimConfig {
	workingAnim?: string;
	thinkingAnim?: string;
	toolAnim?: string;
	width?: "full" | "default" | number;
	randomMode?: boolean;
	enabled?: boolean;
}

function getConfigPath(): string {
	return join(getAgentDir(), "extensions", CONFIG_NAME);
}

function loadConfig(): AnimConfig {
	const path = getConfigPath();
	if (!existsSync(path)) return {};
	try {
		return JSON.parse(readFileSync(path, "utf-8")) as AnimConfig;
	} catch {
		return {};
	}
}

function saveConfig(config: AnimConfig): void {
	const dir = join(getAgentDir(), "extensions");
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
	writeFileSync(getConfigPath(), JSON.stringify(config, null, 2) + "\n");
}

// Horizontal space reserved by pi around the animation.
// - widget: Text with paddingX=1 on each side (+ safety margin)
// - border: since pi 0.85 the working message is embedded in the editor's
//   top border as "── <status> ─", rendered with renderInBorder(width - 5)
const WIDGET_RESERVED = 4;
const BORDER_RESERVED = 6;

function resolveWidth(w: "full" | "default" | number | undefined, reserved = WIDGET_RESERVED): number {
	const max = Math.max(10, (process.stdout.columns || 80) - reserved);
	if (w === "full" || w === undefined) return max;
	if (w === "default") return Math.min(50, max);
	return Math.max(10, Math.min(w, max));
}

interface AnimState {
	workingAnim: string;
	thinkingAnim: string;
	toolAnim: string;
	width: "full" | "default" | number;
	randomMode: boolean;
	frame: number;
	workingTimer: ReturnType<typeof setInterval> | null;
	thinkingTimer: ReturnType<typeof setInterval> | null;
	thinkingLabels: Map<string, Text>;
	theme?: ExtensionContext["ui"]["theme"];
	enabled: boolean;
	isThinking: boolean;
	isToolRunning: boolean;
	currentWorkingCtx: ExtensionContext | null;
}

function getState(): AnimState {
	return (globalThis as any)[STATE_KEY];
}

function renderFrame(animName: string, frame: number, width: number, phase?: AnimPhase): string[] {
	const anim = getAnimation(animName);
	if (!anim) return ["Working..."];
	const result = anim.fn(frame, width, phase);
	return Array.isArray(result) ? result : [result];
}

function pickRandom(cat: AnimCategory): string {
	const anims = getAnimationsForCategory(cat);
	return anims[Math.floor(Math.random() * anims.length)].name;
}

// ─── Thinking patch (monkey-patch AssistantMessageComponent) ─────
function ensurePatch(): void {
	const proto: any = AssistantMessageComponent.prototype as any;
	if (proto[PATCH_KEY]) return;
	proto[PATCH_KEY] = true;

	const original = proto.updateContent;
	proto.updateContent = function patchedUpdateContent(this: any, message: any, ...rest: any[]) {
		// Forward every argument (pi >= 1.x passes `isStreaming` as 2nd arg)
		const result = original.call(this, message, ...rest);
		try {
			const state = getState();
			if (!state?.enabled) return result;
			if (!message?.content || !Array.isArray(message.content)) return result;
			if (!this.contentContainer?.children) return result;
			// Only animate the message currently streaming; finished/historic
			// messages keep pi's plain label. Older pi had no isStreaming field.
			if ("isStreaming" in this && this.isStreaming !== true) return result;
			// Expanded thinking (setting or click override) has no label to animate
			if (!this.hideThinkingBlock && !this.thinkingVisibilityOverrides?.size) return result;

			const labelText: string = typeof this.hiddenThinkingLabel === "string" && this.hiddenThinkingLabel
				? this.hiddenThinkingLabel
				: "Thinking";

			let idx = 0;
			for (const wrapper of this.contentContainer.children as any[]) {
				// pi >= 1.x wraps the thinking component in a MouseRegion (click to expand)
				const child = wrapper && typeof wrapper.setText !== "function" ? wrapper.child : wrapper;
				if (!child || typeof child.setText !== "function") continue;
				if (typeof child.text !== "string" || !child.text.includes(labelText)) continue;

				const key = `${message.timestamp}:${idx++}`;
				state.thinkingLabels.set(key, child as Text);

				// Render animated frame
				const animName = state.randomMode ? pickRandom("thinking") : state.thinkingAnim;
				child.setText(renderFrame(animName, state.frame, 60, "thinking")[0]);
			}
		} catch { /* never break rendering */ }
		return result;
	};
}

export default function (pi: ExtensionAPI) {
	const cfg = loadConfig();
	const state: AnimState = {
		workingAnim: cfg.workingAnim || "crush",
		thinkingAnim: cfg.thinkingAnim || "shimmer",
		toolAnim: cfg.toolAnim || "pipeline",
		width: cfg.width ?? "full",
		randomMode: cfg.randomMode ?? false,
		enabled: cfg.enabled ?? true,
		frame: 0,
		workingTimer: null,
		thinkingTimer: null,
		thinkingLabels: new Map(),
		theme: undefined,
		isThinking: false,
		isToolRunning: false,
		currentWorkingCtx: null,
	};
	(globalThis as any)[STATE_KEY] = state;
	ensurePatch();

	function persistConfig() {
		saveConfig({
			workingAnim: state.workingAnim,
			thinkingAnim: state.thinkingAnim,
			toolAnim: state.toolAnim,
			width: state.width,
			randomMode: state.randomMode,
			enabled: state.enabled,
		});
	}

	// ─── Working animation ───────────────────────────────────────
	let lastAnimLines = 0; // track if we need to switch between message/widget

	// pi UI APIs added after 0.80 — guarded so older pi keeps working.
	function hideBuiltinSpinner(ctx: ExtensionContext) {
		// Our animation replaces pi's spinner; frames: [] hides it entirely.
		ctx.ui.setWorkingIndicator?.({ frames: [] });
	}

	function restoreBuiltinUI(ctx: ExtensionContext) {
		ctx.ui.setWorkingIndicator?.();
		ctx.ui.setWorkingVisible?.(true);
		ctx.ui.setWorkingMessage();
	}

	function startWorkingAnimation(ctx: ExtensionContext) {
		stopWorkingAnimation(ctx);
		if (!state.enabled) return;
		state.frame = 0;
		state.currentWorkingCtx = ctx;
		lastAnimLines = 0;
		hideBuiltinSpinner(ctx);
		const randomWorkingName = state.randomMode ? pickRandom("working") : null;
		const randomThinkingName = state.randomMode ? pickRandom("thinking") : null;
		const randomToolName = state.randomMode ? pickRandom("working") : null;
		state.workingTimer = setInterval(() => {
			state.frame++;
			// Priority: thinking > tool > working
			let animName: string;
			let phase: AnimPhase;
			if (state.isThinking) {
				animName = randomThinkingName || state.thinkingAnim;
				phase = "thinking";
			} else if (state.isToolRunning) {
				animName = randomToolName || state.toolAnim;
				phase = "tool";
			} else {
				animName = randomWorkingName || state.workingAnim;
				phase = "working";
			}
			const anim = getAnimation(animName);
			const multi = (anim?.lines ?? 1) > 1;
			const w = resolveWidth(state.width, multi ? WIDGET_RESERVED : BORDER_RESERVED);
			const lines = renderFrame(animName, state.frame, w, phase);
			try {
				if (lines.length === 1) {
					// Single line: the working message (embedded in the editor border)
					if (lastAnimLines > 1) {
						ctx.ui.setWidget("anim-multi", undefined);
						ctx.ui.setWorkingVisible?.(true);
						hideBuiltinSpinner(ctx);
					}
					ctx.ui.setWorkingMessage(lines[0]);
					lastAnimLines = 1;
				} else {
					// Multi-line: widget above the editor, hide pi's loader row/border status
					if (lastAnimLines <= 1) {
						ctx.ui.setWorkingMessage(undefined);
						ctx.ui.setWorkingVisible?.(false);
					}
					ctx.ui.setWidget("anim-multi", lines);
					lastAnimLines = lines.length;
				}
			} catch {
				// ctx went stale (session replaced/reloaded) — stop quietly
				stopWorkingAnimation();
			}
		}, 60);
	}

	function stopWorkingAnimation(ctx?: ExtensionContext) {
		const clearCtx = ctx || state.currentWorkingCtx;
		if (state.workingTimer) {
			clearInterval(state.workingTimer);
			state.workingTimer = null;
		}
		if (clearCtx) {
			try {
				if (lastAnimLines > 1) clearCtx.ui.setWidget("anim-multi", undefined);
				restoreBuiltinUI(clearCtx);
			} catch { /* stale ctx */ }
		}
		lastAnimLines = 0;
		state.currentWorkingCtx = null;
	}

	// ─── Thinking animation tick ─────────────────────────────────
	function startThinkingTicker() {
		if (state.thinkingTimer) return;
		const randomThinkingName = state.randomMode ? pickRandom("thinking") : null;
		state.thinkingTimer = setInterval(() => {
			state.frame++;
			const animName = randomThinkingName || state.thinkingAnim;
			const lines = renderFrame(animName, state.frame, 60, "thinking");
			for (const [, label] of state.thinkingLabels) {
				// Thinking labels are always single-line Text components
				label.setText(lines[0]);
			}
		}, 60);
	}

	function stopThinkingTicker() {
		if (state.thinkingTimer) {
			clearInterval(state.thinkingTimer);
			state.thinkingTimer = null;
		}
		state.thinkingLabels.clear();
	}

	// ─── Events ──────────────────────────────────────────────────
	pi.on("session_start", async (event, ctx) => {
		state.theme = ctx.ui.theme;
		// Replaces the removed `session_switch` event: new / resume / fork / reload
		if (event.reason !== "startup") {
			state.isThinking = false;
			state.isToolRunning = false;
			stopWorkingAnimation();
			stopThinkingTicker();
		}
	});

	pi.on("agent_start", async (_e, ctx) => {
		startWorkingAnimation(ctx);
	});

	pi.on("agent_end", async (_e, ctx) => {
		state.isThinking = false;
		state.isToolRunning = false;
		stopWorkingAnimation(ctx); // also restores pi's default working UI
		stopThinkingTicker();
	});

	// Fully settled (no retry/compaction/queued continuation). Safety net for
	// aborted runs (Esc) so nothing is left animating.
	pi.on("agent_settled", async (_e, ctx) => {
		if (!state.workingTimer && !state.thinkingTimer) return;
		state.isThinking = false;
		state.isToolRunning = false;
		stopWorkingAnimation(ctx);
		stopThinkingTicker();
	});

	pi.on("message_update", async (event, ctx) => {
		state.theme = ctx.ui.theme;
		const se = event.assistantMessageEvent as any;
		if (!se || typeof se.type !== "string") return;
		if (se.type === "thinking_start" || se.type === "thinking_delta") {
			state.isThinking = true;
			if (state.enabled) startThinkingTicker();
		}
		if (se.type === "thinking_end") {
			state.isThinking = false;
			// Keep label with final frame
		}
		if (se.type === "text_delta") {
			// Content started flowing, no longer thinking
			state.isThinking = false;
		}
	});

	pi.on("message_end", async () => {
		state.isThinking = false;
		stopThinkingTicker();
	});

	pi.on("tool_execution_start", async () => {
		state.isToolRunning = true;
	});

	pi.on("tool_execution_end", async () => {
		state.isToolRunning = false;
	});

	pi.on("session_shutdown", async () => {
		stopWorkingAnimation();
		stopThinkingTicker();
	});

	// ─── Showcase (used by /animation showcase) ─────────────────
	async function runShowcase(ctx: ExtensionContext) {
		await ctx.ui.custom<string | null>((tui, theme, _keybindings, done) => {
			let idx = 0;
			let frame = 0;

			const timer = setInterval(() => {
				frame++;
				tui.requestRender();
			}, 50);

			return {
				invalidate() {},
				dispose() { clearInterval(timer); },
				handleInput(data: string) {
					if (matchesKey(data, "escape") || data === "q") {
						clearInterval(timer);
						done(null);
					} else if (matchesKey(data, "right") || data === "l" || data === "n") {
						idx = (idx + 1) % ANIMATIONS.length;
						frame = 0;
					} else if (matchesKey(data, "left") || data === "h" || data === "p") {
						idx = (idx - 1 + ANIMATIONS.length) % ANIMATIONS.length;
						frame = 0;
					} else if (matchesKey(data, "enter") || data === " ") {
						clearInterval(timer);
						done(ANIMATIONS[idx].name);
					}
				},
				render(width: number): string[] {
					const anim = ANIMATIONS[idx];
					const w = resolveWidth(state.width);
					const raw = anim.fn(frame, Math.min(w, width - 4));
					const rendered = Array.isArray(raw) ? raw : [raw];
					const out: string[] = [];
					out.push("");
					out.push(theme.fg("accent", "  ▶ Animation Showcase"));
					out.push("");
					for (const line of rendered) out.push(`  ${line}`);
					out.push("");
					out.push(
						theme.fg("muted", `  [${idx + 1}/${ANIMATIONS.length}] `) +
						theme.fg("text", anim.name) +
						theme.fg("muted", ` (${anim.category}, ${anim.lines}L) — ${anim.description}`)
					);
					out.push("");
					out.push(theme.fg("dim", "  ←/→ switch  •  Enter/Space select  •  Esc/q quit"));
					out.push("");
					return out;
				},
			};
		}).then((selectedName) => {
			if (selectedName) {
				state.enabled = true;
				state.randomMode = false;
				state.workingAnim = selectedName;
				state.thinkingAnim = selectedName;
				state.toolAnim = selectedName;
				persistConfig();
				ctx.ui.notify(`Animation set to: ${selectedName} (all states)`, "info");
			}
		});
	}

	// ─── Single /animation command ───────────────────────────────
	pi.registerCommand("animation", {
		description: "Animated indicators: showcase, set <name>, width, on/off",
		getArgumentCompletions: (prefix) => {
			const items = [
				// Subcommands
				{ value: "showcase", label: "showcase", description: "Browse all animations interactively" },
				{ value: "on", label: "on", description: "Enable animations" },
				{ value: "off", label: "off", description: "Disable animations" },
				{ value: "random", label: "random", description: "Random animation each time" },
				// Width
				{ value: "width full", label: "width full", description: "Full terminal width" },
				{ value: "width default", label: "width default", description: "50 columns" },
				// Direct set (all states)
				...ANIMATIONS.map(a => ({
					value: a.name,
					label: a.name,
					description: `[${a.category}, ${a.lines}L] ${a.description}`,
				})),
				// Per-state
				...ANIMATIONS.map(a => ({
					value: `working:${a.name}`,
					label: `working:${a.name}`,
					description: `Working → ${a.description}`,
				})),
				...ANIMATIONS.map(a => ({
					value: `thinking:${a.name}`,
					label: `thinking:${a.name}`,
					description: `Thinking → ${a.description}`,
				})),
				...ANIMATIONS.map(a => ({
					value: `tool:${a.name}`,
					label: `tool:${a.name}`,
					description: `Tool → ${a.description}`,
				})),
			];
			if (!prefix) return items;
			return items.filter(i => i.value.startsWith(prefix));
		},
		handler: async (args, ctx) => {
			const arg = args.trim().toLowerCase();

			// ── No args: show status ──
			if (!arg) {
				const status = state.enabled
					? `Working: ${state.workingAnim}  •  Thinking: ${state.thinkingAnim}  •  Tool: ${state.toolAnim}  •  Width: ${state.width}${state.randomMode ? "  •  (random)" : ""}`
					: "Animations disabled";
				const list = ANIMATIONS.map(a =>
					`  ${a.name.padEnd(20)} [${a.category.padEnd(8)} ${a.lines}L] ${a.description}`
				).join("\n");
				ctx.ui.notify(`${status}\n\nAnimations:\n${list}\n\nUsage:\n  /animation showcase          Browse & pick\n  /animation <name>            Set all states\n  /animation working:<name>    Set working only\n  /animation thinking:<name>   Set thinking only\n  /animation tool:<name>       Set tool only\n  /animation width full|default|<n>\n  /animation on|off|random`, "info");
				return;
			}

			// ── showcase ──
			if (arg === "showcase") {
				await runShowcase(ctx);
				return;
			}

			// ── on/off/random ──
			if (arg === "off") {
				state.enabled = false;
				stopWorkingAnimation(ctx);
				stopThinkingTicker();
				persistConfig();
				ctx.ui.notify("Animations disabled", "info");
				return;
			}
			if (arg === "on") {
				state.enabled = true;
				state.randomMode = false;
				persistConfig();
				ctx.ui.notify(`Animations enabled`, "info");
				return;
			}
			if (arg === "random") {
				state.enabled = true;
				state.randomMode = true;
				persistConfig();
				ctx.ui.notify("Random mode enabled", "info");
				return;
			}

			// ── width ──
			if (arg.startsWith("width")) {
				const val = arg.slice(5).trim();
				if (!val) {
					ctx.ui.notify(`Width: ${state.width}`, "info");
					return;
				}
				if (val === "full") {
					state.width = "full";
				} else if (val === "default") {
					state.width = "default";
				} else {
					const n = parseInt(val, 10);
					if (isNaN(n) || n < 10) {
						ctx.ui.notify("Width: full | default | number >= 10", "error");
						return;
					}
					state.width = n;
				}
				persistConfig();
				ctx.ui.notify(`Width set to: ${state.width}`, "info");
				return;
			}

			// ── Set animation: "name" or "working:name" etc ──
			let target: "all" | "working" | "thinking" | "tool" = "all";
			let name = arg;
			if (arg.startsWith("working:")) { target = "working"; name = arg.slice(8); }
			else if (arg.startsWith("thinking:")) { target = "thinking"; name = arg.slice(9); }
			else if (arg.startsWith("tool:")) { target = "tool"; name = arg.slice(5); }

			const anim = getAnimation(name);
			if (!anim) {
				ctx.ui.notify(`Unknown: "${name}". Try /animation showcase`, "error");
				return;
			}

			state.enabled = true;
			state.randomMode = false;
			if (target === "all" || target === "working") state.workingAnim = name;
			if (target === "all" || target === "thinking") state.thinkingAnim = name;
			if (target === "all" || target === "tool") state.toolAnim = name;
			persistConfig();

			const msg = target === "all"
				? `All → ${name}`
				: `${target} → ${name}`;
			ctx.ui.notify(msg, "info");
		},
	});
}
